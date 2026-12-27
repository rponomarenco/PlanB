import { Config, DB, Env, Fail, User, q, one, all, must, entry, balances, saveConfig, energyOf, tg, now, DAY, Cur } from './core';
import { finishEvent } from './features';
import { gameStats } from './games';

const int = (v: unknown, min = -1e12, max = 1e12) => { const n = Number(v); if (!Number.isSafeInteger(n) || n < min || n > max) throw new Fail('Некорректное число'); return n; };
const str = (v: unknown, max = 500) => { if (typeof v !== 'string' || !v.trim()) throw new Fail('Заполните все поля'); return v.trim().slice(0, max); };
const cur = (v: unknown): Cur => { if (v !== 'BONK' && v !== 'PLANB' && v !== 'MOVES') throw new Fail('Неизвестная валюта'); return v; };

export async function adminApi(db: DB, env: Env, c: Config, admin: User, action: string, b: any) {
  const owner = String(admin.id) === String(env.OWNER_ID);
  if (!owner && !(await one(db, 'SELECT 1 x FROM admins WHERE user_id=?', admin.id))) throw new Fail('Нет доступа', 403);
  const log = (data: unknown = b) => q(db, 'INSERT INTO admin_log(admin_id,action,data,at) VALUES(?,?,?,?)', admin.id, action, JSON.stringify(data).slice(0, 2000), now());
  const t = now();
  switch (action) {
    case 'dashboard': {
      const days = Math.min(90, int(b.days ?? 14, 1));
      const from = t - days * DAY;
      const stats = await one(db, `SELECT
        (SELECT COUNT(*) FROM users) users, (SELECT COUNT(*) FROM users WHERE created>?1) new24, (SELECT COUNT(*) FROM users WHERE last_seen>?1) active24,
        (SELECT COUNT(*) FROM users WHERE last_seen>?2) online, (SELECT COUNT(*) FROM scores) sessions, (SELECT COALESCE(SUM(wins),0) FROM users) wins,
        (SELECT COALESCE(SUM(amount),0) FROM ledger WHERE cur='BONK' AND amount>0 AND idem NOT LIKE 'wdr:%') bonkIssued,
        (SELECT COALESCE(SUM(amount),0) FROM ledger WHERE cur='PLANB' AND amount>0) planbIssued,
        (SELECT COALESCE(SUM(amount),0) FROM balances WHERE cur='BONK') bonkHeld, (SELECT COALESCE(SUM(amount),0) FROM balances WHERE cur='PLANB') planbHeld,
        (SELECT COUNT(*) FROM users WHERE ref_by IS NOT NULL) referrals, (SELECT COALESCE(SUM(stars),0) FROM orders WHERE status='paid') stars,
        (SELECT COUNT(*) FROM users WHERE plan<>'free' AND plan_until>?3) subs, (SELECT COUNT(*) FROM withdrawals WHERE status IN ('pending','approved')) withdrawals`,
        t - DAY, t - 300_000, t);
      const chart = async (sql: string) => all(db, sql, from);
      return {
        stats, games: await gameStats(db),
        signups: await chart("SELECT date(created/1000,'unixepoch') d, COUNT(*) v FROM users WHERE created>? GROUP BY d ORDER BY d"),
        revenue: await chart("SELECT date(paid_at/1000,'unixepoch') d, SUM(stars) v FROM orders WHERE status='paid' AND paid_at>? GROUP BY d ORDER BY d"),
        bonk: await chart("SELECT date(at/1000,'unixepoch') d, SUM(amount) v FROM ledger WHERE cur='BONK' AND amount>0 AND at>? GROUP BY d ORDER BY d"),
      };
    }
    case 'user': {
      const u = await one<User>(db, 'SELECT * FROM users WHERE id=?', int(b.id, 1));
      if (!u) throw new Fail('Пользователь не найден', 404);
      return {
        user: u, balances: await balances(db, u.id), energy: energyOf(u, c),
        ledger: await all(db, 'SELECT cur,amount,reason,at FROM ledger WHERE user_id=? ORDER BY id DESC LIMIT 50', u.id),
        scores: await all(db, 'SELECT game,score,at FROM scores WHERE user_id=? ORDER BY at DESC LIMIT 30', u.id),
        referrals: await all(db, 'SELECT id,first_name,ref_qualified FROM users WHERE ref_by=? LIMIT 100', u.id),
        suspicious: await all(db, 'SELECT kind,data,at FROM suspicious WHERE user_id=? ORDER BY id DESC LIMIT 20', u.id),
      };
    }
    case 'adjust': {
      const id = int(b.id, 1), amount = int(b.amount), reason = str(b.reason, 200), c2 = cur(b.cur);
      if (!(await one(db, 'SELECT 1 x FROM users WHERE id=?', id))) throw new Fail('Пользователь не найден', 404);
      try { await db.batch([...entry(db, id, c2, amount, `Админ: ${reason}`, `adm:${str(b.key, 60)}`), log()]); }
      catch { throw new Fail('Операция отклонена: повтор или баланс ушёл бы в минус', 409); }
      return { ok: true };
    }
    case 'ban': await db.batch([q(db, 'UPDATE users SET banned=? WHERE id=?', b.banned ? 1 : 0, int(b.id, 1)), log()]); return { ok: true };
    case 'clearRisk': await db.batch([q(db, 'UPDATE users SET risk=0 WHERE id=?', int(b.id, 1)), log()]); return { ok: true };
    case 'config': return { config: c };
    case 'saveConfig': {
      let patch: any;
      try { patch = typeof b.patch === 'string' ? JSON.parse(b.patch) : b.patch; } catch { throw new Fail('Ошибка в JSON'); }
      if (!patch || typeof patch !== 'object') throw new Fail('Пустые настройки');
      check(c, patch);
      if (patch.wallet?.bonkUsd !== undefined) patch.wallet.priceAt = t;
      const next = await saveConfig(db, patch); await log(patch).run(); return { config: next };
    }
    case 'tasks': return { rows: await all(db, 'SELECT t.*, (SELECT COUNT(*) FROM task_done d WHERE d.task_id=t.id) completions FROM tasks t ORDER BY id DESC') };
    case 'taskSave': {
      const types = ['channel', 'invite', 'achievement', 'streak', 'games', 'event'];
      if (!types.includes(b.type)) throw new Fail('Тип: ' + types.join(', '));
      const v = [str(b.title, 80), str(b.description, 300), str(b.icon || '⭐', 8), b.type, str(String(b.target), 100), cur(b.cur), int(b.reward, 1, 1e9),
        ['pro', 'vip'].includes(b.plan) ? b.plan : '', b.daily ? 1 : 0, Number(b.days) > 0 ? t + int(b.days, 1, 3650) * DAY : 0, b.active === false ? 0 : 1];
      await db.batch([b.id
        ? q(db, 'UPDATE tasks SET title=?,description=?,icon=?,type=?,target=?,cur=?,reward=?,plan=?,daily=?,ends=?,active=? WHERE id=?', ...v, int(b.id, 1))
        : q(db, 'INSERT INTO tasks(title,description,icon,type,target,cur,reward,plan,daily,ends,active) VALUES(?,?,?,?,?,?,?,?,?,?,?)', ...v), log()]);
      return { ok: true };
    }
    case 'taskDelete': await db.batch([q(db, 'DELETE FROM tasks WHERE id=?', int(b.id, 1)), log()]); return { ok: true };
    case 'withdrawals': return { rows: await all(db, "SELECT w.*, u.first_name name, u.risk FROM withdrawals w JOIN users u ON u.id=w.user_id ORDER BY (w.status IN ('pending','approved')) DESC, w.id DESC LIMIT 200") };
    case 'withdrawSet': {
      const w = await one(db, 'SELECT * FROM withdrawals WHERE id=?', int(b.id, 1));
      const next: Record<string, string[]> = { pending: ['approved', 'rejected'], approved: ['paid', 'rejected'] };
      if (!w || !next[w.status]?.includes(b.status)) throw new Fail('Такая смена статуса невозможна');
      const tx = b.status === 'paid' ? str(b.tx, 120) : null;
      const s = [q(db, 'UPDATE withdrawals SET status=?, tx=?, note=?, updated=? WHERE id=? AND status=?', b.status, tx, String(b.note ?? '').slice(0, 200), t, w.id, w.status), must(db), log()];
      if (b.status === 'rejected') s.push(...entry(db, w.user_id, 'BONK', w.amount, 'Возврат: заявка отклонена', `wdr:${w.id}`));
      try { await db.batch(s); } catch { throw new Fail('Заявка уже изменена или хеш транзакции повторяется', 409); }
      return { ok: true };
    }
    case 'events': return { rows: await all(db, 'SELECT * FROM events ORDER BY id DESC LIMIT 50') };
    case 'eventCreate': {
      const prizes = String(b.prizes).split(',').map((x) => int(x.trim(), 0, 1e9));
      if (prizes.length > 10) throw new Fail('Не больше 10 призовых мест');
      if (!c.games[b.game]) throw new Fail('Игры: ' + Object.keys(c.games).join(', '));
      await db.batch([q(db, 'INSERT INTO events(title,game,starts,ends,cur,prizes) VALUES(?,?,?,?,?,?)', str(b.title, 80), b.game, t, t + int(b.hours, 1, 24 * 90) * 3_600_000, cur(b.cur), JSON.stringify(prizes)), log()]);
      return { ok: true };
    }
    case 'eventFinish': { const r = await finishEvent(db, c, int(b.id, 1)); await log().run(); return r; }
    case 'news': await db.batch([q(db, 'INSERT INTO news(title,body,at) VALUES(?,?,?)', str(b.title, 80), str(b.body, 600), t), log()]); return { ok: true };
    case 'tickets': return { rows: await all(db, 'SELECT * FROM tickets ORDER BY (reply IS NULL) DESC, id DESC LIMIT 100') };
    case 'ticketReply': {
      const tk = await one(db, 'SELECT * FROM tickets WHERE id=?', int(b.id, 1));
      if (!tk) throw new Fail('Не найдено', 404);
      const reply = str(b.reply, 1000);
      await db.batch([q(db, 'UPDATE tickets SET reply=? WHERE id=?', reply, tk.id), log()]);
      await tg(env, 'sendMessage', { chat_id: tk.user_id, text: 'Поддержка PLANB:\n' + reply }).catch(() => {});
      return { ok: true };
    }
    case 'payments': return { rows: await all(db, "SELECT * FROM orders WHERE status<>'new' ORDER BY paid_at DESC LIMIT 100") };
    case 'refund': {
      const o = await one(db, "SELECT * FROM orders WHERE id=? AND status='paid'", str(b.id, 60));
      if (!o) throw new Fail('Платёж не найден');
      await tg(env, 'refundStarPayment', { user_id: o.user_id, telegram_payment_charge_id: o.charge_id });
      const s = [q(db, "UPDATE orders SET status='refunded' WHERE id=?", o.id), log()];
      if (o.kind === 'plan') s.push(q(db, "UPDATE users SET plan='free', plan_until=0 WHERE id=?", o.user_id));
      else { const have = (await balances(db, o.user_id)).MOVES; const take = Math.min(have, o.moves); if (take) s.push(...entry(db, o.user_id, 'MOVES', -take, 'Возврат покупки', `refund:${o.id}`)); }
      await db.batch(s); return { ok: true };
    }
    case 'admins': return { rows: await all(db, 'SELECT user_id FROM admins') };
    case 'adminSet': {
      if (!owner) throw new Fail('Только владелец', 403);
      await db.batch([b.remove ? q(db, 'DELETE FROM admins WHERE user_id=?', int(b.id, 1)) : q(db, 'INSERT OR IGNORE INTO admins VALUES(?)', int(b.id, 1)), log()]);
      return { ok: true };
    }
    case 'logs': return { rows: await all(db, 'SELECT * FROM admin_log ORDER BY id DESC LIMIT 100'), suspicious: await all(db, 'SELECT * FROM suspicious ORDER BY id DESC LIMIT 100') };
  }
  throw new Fail('Неизвестное действие', 404);
}

/** Настройки: только известные ключи, числа неотрицательные, типы совпадают. */
function check(base: any, patch: any, path = '') {
  for (const [k, v] of Object.entries(patch)) {
    const name = path + k;
    if (!(k in base)) throw new Fail('Неизвестная настройка: ' + name);
    const b = base[k];
    if (typeof b !== typeof v || Array.isArray(b) !== Array.isArray(v) || v === null) throw new Fail('Неверный тип: ' + name);
    if (typeof v === 'number' && !(v >= 0 && Number.isFinite(v))) throw new Fail('Отрицательное значение: ' + name);
    if (Array.isArray(v)) { if (v.some((x) => typeof x === 'number' && !(x >= 0))) throw new Fail('Отрицательное значение: ' + name); }
    else if (typeof v === 'object') check(b, v, name + '.');
    if (k === 'network' && v !== 'ton' && v !== 'solana') throw new Fail('network: ton или solana');
    if (k === 'mode' && v !== 'daily' && v !== 'rate') throw new Fail('mode: daily или rate');
  }
}
