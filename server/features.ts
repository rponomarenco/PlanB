import { Config, DB, Env, Fail, User, q, one, all, must, entry, balances, energyOf, planOf, tg, now, DAY, dayKey, isConflict, Cur } from './core';

/* ---------- Регистрация и рефералы ---------- */
export async function register(db: DB, c: Config, tu: { id: number; username?: string; first_name?: string; photo_url?: string }, start: string) {
  let u = await one<User>(db, 'SELECT * FROM users WHERE id=?', tu.id);
  const t = now();
  if (!u) {
    let ref: number | null = null;
    const m = /^ref_(\d{1,15})$/.exec(start);
    if (m && Number(m[1]) !== tu.id && (await one(db, 'SELECT id FROM users WHERE id=? AND banned=0', Number(m[1])))) ref = Number(m[1]);
    await q(db, 'INSERT OR IGNORE INTO users(id,username,first_name,photo,created,last_seen,energy,energy_at,ref_by) VALUES(?,?,?,?,?,?,?,?,?)',
      tu.id, tu.username ?? '', tu.first_name ?? '', tu.photo_url ?? '', t, t, c.energy.daily, t, ref).run();
  } else {
    await q(db, 'UPDATE users SET username=?, first_name=?, photo=?, last_seen=? WHERE id=?', tu.username ?? '', tu.first_name ?? '', tu.photo_url ?? '', t, tu.id).run();
  }
  u = (await one<User>(db, 'SELECT * FROM users WHERE id=?', tu.id))!;
  if (u.banned) throw new Fail('Аккаунт заблокирован. Напишите в поддержку: /paysupport в боте', 403);
  return u;
}

const reward = (db: DB, uid: number, [bonk, planb]: number[], reason: string, key: string) => [
  ...(bonk > 0 ? entry(db, uid, 'BONK', bonk, reason, key + ':b') : []),
  ...(planb > 0 ? entry(db, uid, 'PLANB', planb, reason, key + ':p') : []),
];

/** Бонус начисляется только когда друг реально поиграл. Реферальные выплаты идут из того же дневного бюджета BONK. */
export async function qualifyReferral(db: DB, c: Config, uid: number) {
  const u = await one<User>(db, 'SELECT * FROM users WHERE id=?', uid);
  if (!u?.ref_by || u.ref_qualified || u.actions < c.referral.activeAfter || u.risk >= c.riskLimit) return;
  const p = await one<User>(db, 'SELECT * FROM users WHERE id=?', u.ref_by);
  if (!p || p.banned || p.risk >= c.riskLimit) return;
  const count = (await one(db, 'SELECT COUNT(*) n FROM users WHERE ref_by=? AND ref_qualified=1', p.id))!.n + 1;
  const ms = c.referral.milestones.find((m) => m.n === count);
  const parts: [number, number[], string, string][] = [
    [p.id, c.referral.inviter, 'Активный друг', `ref:${uid}`],
    [uid, c.referral.friend, 'Бонус приглашённого', `refme:${uid}`],
  ];
  if (ms) parts.push([p.id, [ms.bonk, ms.planb], `${ms.n} активных друзей`, `ms:${p.id}:${ms.n}`]);
  if (p.ref_by) parts.push([p.ref_by, c.referral.level2, 'Друг 2-го уровня', `ref2:${uid}`]);
  const bonk = parts.reduce((s, x) => s + x[1][0], 0), day = dayKey();
  try {
    await db.batch([
      q(db, 'UPDATE users SET ref_qualified=1 WHERE id=? AND ref_qualified=0', uid), must(db),
      q(db, 'INSERT OR IGNORE INTO budget(day,spent,cap) VALUES(?,0,?)', day, c.budget.dailyBonk),
      q(db, 'UPDATE budget SET cap=MAX(spent,?), spent=spent+? WHERE day=? AND spent+?<=?', c.budget.dailyBonk, bonk, day, bonk, c.budget.dailyBonk), must(db),
      ...parts.flatMap(([id, r, why, key]) => reward(db, id, r, why, key)),
    ]);
  } catch (e) { if (!isConflict(e)) throw e; }
}

export async function friends(db: DB, env: Env, c: Config, u: User) {
  const list = await all(db, 'SELECT first_name name, created, ref_qualified active FROM users WHERE ref_by=? ORDER BY created DESC LIMIT 100', u.id);
  const totals = await one(db, 'SELECT COUNT(*) n, COALESCE(SUM(ref_qualified),0) a FROM users WHERE ref_by=?', u.id);
  const earned = await all(db, "SELECT cur, SUM(amount) s FROM ledger WHERE user_id=? AND (idem LIKE 'ref%' OR idem LIKE 'ms:%') AND idem NOT LIKE 'refme:%' GROUP BY cur", u.id);
  return { link: `https://t.me/${env.BOT_USERNAME}?startapp=ref_${u.id}`, invited: totals!.n, active: totals!.a, list, earned, rules: c.referral };
}

/* ---------- PLANB Daily ---------- */
export function dailyInfo(c: Config, u: User) {
  const alive = now() - u.last_claim < 2 * DAY;
  const next = (alive ? u.streak : 0) + 1;
  const d = c.daily;
  const amount = Math.floor((d.base + Math.min(d.maxBonus, (next - 1) * d.perStreak) + (next % 7 === 0 ? d.week : 0)) * c.plans[planOf(u, c)].mult);
  return { streak: alive ? u.streak : 0, amount, nextAt: u.last_claim ? u.last_claim + DAY : 0, day: next };
}
export async function claimDaily(db: DB, c: Config, u: User) {
  const info = dailyInfo(c, u);
  if (info.nextAt > now()) throw new Fail('Награда ещё не готова', 409);
  try {
    await db.batch([
      q(db, 'UPDATE users SET last_claim=?, streak=? WHERE id=? AND last_claim=?', now(), info.day, u.id, u.last_claim), must(db),
      ...entry(db, u.id, 'PLANB', info.amount, `Daily, день ${info.day}`, `daily:${u.id}:${u.last_claim}`),
    ]);
  } catch (e) { if (isConflict(e)) throw new Fail('Награда уже получена', 409); throw e; }
  return { amount: info.amount, streak: info.day };
}

/* ---------- Задания ---------- */
const period = (t: any) => (t.daily ? dayKey() : 'once');
const planRank: Record<string, number> = { '': 0, free: 0, pro: 1, vip: 2 };
export async function tasks(db: DB, c: Config, u: User) {
  const rows = await all(db, 'SELECT * FROM tasks WHERE active=1 AND (ends=0 OR ends>?) ORDER BY id DESC', now());
  const done = new Set((await all(db, 'SELECT task_id,period FROM task_done WHERE user_id=?', u.id)).map((d) => `${d.task_id}:${d.period}`));
  return rows.map((t) => ({ ...t, done: done.has(`${t.id}:${period(t)}`), locked: planRank[planOf(u, c)] < planRank[t.plan] }));
}
export async function completeTask(db: DB, env: Env, c: Config, u: User, id: number) {
  const t = (await tasks(db, c, u)).find((x) => x.id === id);
  if (!t) throw new Fail('Задание недоступно', 404);
  if (t.done) throw new Fail('Уже выполнено', 409);
  if (t.locked) throw new Fail(`Нужна подписка ${t.plan.toUpperCase()}`, 403);
  const n = Number(t.target) || 1;
  let ok = false;
  if (t.type === 'channel') {
    const m = await tg(env, 'getChatMember', { chat_id: t.target, user_id: u.id });
    ok = ['member', 'administrator', 'creator'].includes(m.status) || (m.status === 'restricted' && m.is_member);
  } else if (t.type === 'invite') ok = (await one(db, 'SELECT COUNT(*) n FROM users WHERE ref_by=? AND ref_qualified=1', u.id))!.n >= n;
  else if (t.type === 'achievement') ok = !!(await one(db, 'SELECT 1 x FROM achievements WHERE user_id=? AND code=?', u.id, t.target));
  else if (t.type === 'streak') ok = dailyInfo(c, u).streak >= n;
  else if (t.type === 'games') ok = u.games >= n;
  else if (t.type === 'event') ok = !!(await one(db, 'SELECT 1 x FROM scores s JOIN events e ON s.game=e.game AND s.at BETWEEN e.starts AND e.ends WHERE e.id=? AND s.user_id=?', n, u.id));
  if (!ok) throw new Fail(t.type === 'channel' ? 'Сначала подпишитесь на канал' : 'Условие ещё не выполнено');
  try {
    await db.batch([
      q(db, 'INSERT INTO task_done(user_id,task_id,period,at) VALUES(?,?,?,?)', u.id, t.id, period(t), now()),
      ...entry(db, u.id, t.cur as Cur, t.reward, `Задание: ${t.title}`, `task:${u.id}:${t.id}:${period(t)}`),
    ]);
  } catch (e) { if (isConflict(e)) throw new Fail('Уже выполнено', 409); throw e; }
  return { cur: t.cur, reward: t.reward };
}

/* ---------- Магазин: только Telegram Stars ---------- */
export async function buy(db: DB, env: Env, c: Config, u: User, kind: string, item: string) {
  const p = kind === 'plan' ? c.plans[item] : kind === 'pack' ? c.packs[item] : null;
  if (!p || !p.on || !(p.stars > 0)) throw new Fail('Товар недоступен');
  const id = crypto.randomUUID();
  const title = kind === 'plan' ? `PLANB ${(p as any).name}, ${(p as any).days} дн.` : `${(p as any).moves} ходов`;
  await q(db, 'INSERT INTO orders(id,user_id,kind,item,stars,days,moves,status,at) VALUES(?,?,?,?,?,?,?,?,?)',
    id, u.id, kind, item, p.stars, (p as any).days ?? 0, (p as any).moves ?? 0, 'new', now()).run();
  const link = await tg(env, 'createInvoiceLink', { title, description: title, payload: id, currency: 'XTR', prices: [{ label: title, amount: p.stars }] });
  return { link };
}
export async function fulfil(db: DB, c: Config, orderId: string, uid: number, stars: number, chargeId: string) {
  const o = await one(db, 'SELECT * FROM orders WHERE id=?', orderId);
  if (!o || o.user_id !== uid || o.stars !== stars) throw new Fail('Заказ не совпадает');
  if (o.status !== 'new') return;
  const s = [q(db, "UPDATE orders SET status='paid', charge_id=?, paid_at=? WHERE id=? AND status='new'", chargeId, now(), o.id), must(db)];
  if (o.kind === 'pack') s.push(...entry(db, uid, 'MOVES', o.moves, 'Покупка ходов', `buy:${o.id}`));
  else {
    const u = (await one<User>(db, 'SELECT * FROM users WHERE id=?', uid))!;
    const from = u.plan === o.item && u.plan_until > now() ? u.plan_until : now();
    const e = energyOf(u, c);
    const bonus = Math.max(0, (c.plans[o.item]?.energy ?? 0) - c.plans[planOf(u, c)].energy);
    s.push(q(db, 'UPDATE users SET plan=?, plan_until=?, energy=?, energy_at=?, ver=ver+1 WHERE id=? AND ver=?', o.item, from + o.days * DAY, e.value + bonus, e.at, uid, u.ver), must(db));
  }
  // при конфликте бросаем ошибку: Telegram повторит webhook, и оплата не потеряется
  await db.batch(s);
}

/* ---------- Кошелёк и вывод ---------- */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function validAddress(a: string, network: string) {
  if (network === 'solana') { // base58 ровно на 32 байта
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return false;
    let n = 0n; for (const ch of a) n = n * 58n + BigInt(B58.indexOf(ch));
    const zeros = a.length - a.replace(/^1+/, '').length;
    return zeros + (n ? Math.ceil(n.toString(16).length / 2) : 0) === 32;
  }
  // TON user-friendly: 36 байт, тег 0x11/0x51 (mainnet) и CRC16
  if (!/^[A-Za-z0-9+/_-]{48}$/.test(a)) return false;
  const bytes = Uint8Array.from(atob(a.replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0));
  let crc = 0;
  for (const b of bytes.slice(0, 34)) { crc ^= b << 8; for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff; }
  return (bytes[0] === 0x11 || bytes[0] === 0x51) && crc === ((bytes[34] << 8) | bytes[35]);
}
const priceFresh = (c: Config) => c.wallet.bonkUsd > 0 && now() - c.wallet.priceAt < 2 * DAY;
export async function wallet(db: DB, c: Config, u: User) {
  const w = c.wallet, bal = await balances(db, u.id);
  return {
    balance: bal.BONK, usd: bal.BONK * w.bonkUsd, price: w.bonkUsd, fee: w.feeBonk, network: w.network, minUsd: w.minUsd,
    minBonk: w.bonkUsd > 0 ? Math.ceil(w.minUsd / w.bonkUsd) : 0, enabled: w.enabled && priceFresh(c),
    history: await all(db, "SELECT amount,reason,at FROM ledger WHERE user_id=? AND cur='BONK' ORDER BY id DESC LIMIT 50", u.id),
    withdrawals: await all(db, 'SELECT id,amount,fee,usd,network,address,status,tx,note,at FROM withdrawals WHERE user_id=? ORDER BY id DESC LIMIT 20', u.id),
  };
}
export async function withdraw(db: DB, c: Config, u: User, amount: number, address: string) {
  const w = c.wallet;
  if (!w.enabled || !priceFresh(c)) throw new Fail('Выводы пока не открыты');
  if (u.risk >= c.riskLimit) throw new Fail('Аккаунт на проверке. Напишите в поддержку', 403);
  if (!Number.isSafeInteger(amount) || amount <= w.feeBonk) throw new Fail('Некорректная сумма');
  if (amount * w.bonkUsd < w.minUsd) throw new Fail(`Минимальный вывод $${w.minUsd}`);
  if (typeof address !== 'string' || !validAddress(address.trim(), w.network)) throw new Fail('Проверьте адрес кошелька');
  const id = `${u.id}:${crypto.randomUUID()}`;
  try {
    await db.batch([
      q(db, "INSERT INTO withdrawals(user_id,amount,fee,usd,network,address,status,at,updated) VALUES(?,?,?,?,?,?,'pending',?,?)",
        u.id, amount, w.feeBonk, amount * w.bonkUsd, w.network, address.trim(), now(), now()),
      ...entry(db, u.id, 'BONK', -amount, 'Заявка на вывод', `wd:${id}`),
    ]);
  } catch (e) {
    if (isConflict(e)) throw new Fail(String(e).includes('amount') ? 'Недостаточно BONK' : 'Уже есть открытая заявка или не хватает BONK', 409);
    throw e;
  }
  return { ok: true };
}

/* ---------- Рейтинги и события ---------- */
export async function leaderboard(db: DB, c: Config, uid: number, game: string, span: string) {
  const since = span === 'week' ? now() - 7 * DAY : span === 'month' ? now() - 30 * DAY : 0;
  const clean = 'u.banned=0 AND u.risk<' + Number(c.riskLimit);
  let sql: string, args: unknown[];
  if (game === 'achievements') { sql = `SELECT u.id, u.first_name name, COUNT(*) score FROM achievements a JOIN users u ON u.id=a.user_id WHERE a.at>=? AND a.code NOT LIKE 'daily%' AND ${clean} GROUP BY u.id`; args = [since]; }
  else if (game === 'all') { sql = `SELECT u.id, u.first_name name, SUM(s.best) score FROM (SELECT user_id, game, MAX(score) best FROM scores WHERE at>=? GROUP BY user_id, game) s JOIN users u ON u.id=s.user_id WHERE ${clean} GROUP BY u.id`; args = [since]; }
  else { sql = `SELECT u.id, u.first_name name, MAX(s.score) score FROM scores s JOIN users u ON u.id=s.user_id WHERE s.game=? AND s.at>=? AND ${clean} GROUP BY u.id`; args = [game, since]; }
  const rows = await all(db, `${sql} ORDER BY score DESC LIMIT 100`, ...args);
  return { rows: rows.map((r, i) => ({ place: i + 1, name: r.name, score: r.score, me: r.id === uid })) };
}
export async function finishEvent(db: DB, c: Config, id: number) {
  const e = await one(db, 'SELECT * FROM events WHERE id=? AND done=0 AND ends<?', id, now());
  if (!e) throw new Fail('Событие ещё идёт или уже закрыто');
  const prizes: number[] = JSON.parse(e.prizes);
  const top = await all(db, `SELECT s.user_id uid, MAX(s.score) m FROM scores s JOIN users u ON u.id=s.user_id WHERE s.game=? AND s.at BETWEEN ? AND ? AND u.banned=0 AND u.risk<? GROUP BY s.user_id ORDER BY m DESC LIMIT ?`,
    e.game, e.starts, e.ends, c.riskLimit, prizes.length);
  await db.batch([
    q(db, 'UPDATE events SET done=1 WHERE id=? AND done=0', id), must(db),
    ...top.flatMap((t, i) => prizes[i] > 0 ? entry(db, t.uid, e.cur as Cur, prizes[i], `Турнир «${e.title}», ${i + 1} место`, `ev:${id}:${t.uid}`) : []),
  ]);
  return { winners: top.length };
}

export async function me(db: DB, env: Env, c: Config, u: User) {
  const owner = String(u.id) === String(env.OWNER_ID);
  return {
    user: { id: u.id, name: u.first_name, username: u.username, photo: u.photo, created: u.created, games: u.games, wins: u.wins, level: 1 + Math.floor(Math.sqrt(u.xp / 100)) },
    admin: owner || !!(await one(db, 'SELECT 1 x FROM admins WHERE user_id=?', u.id)),
    balances: await balances(db, u.id), energy: energyOf(u, c), plan: planOf(u, c), planUntil: u.plan_until,
    daily: dailyInfo(c, u), games: c.games,
    friends: (await one(db, 'SELECT COUNT(*) n FROM users WHERE ref_by=?', u.id))!.n,
    news: await all(db, 'SELECT title,body,at FROM news ORDER BY id DESC LIMIT 5'),
    events: await all(db, 'SELECT title,game,ends,cur,prizes FROM events WHERE done=0 AND starts<=? AND ends>? ORDER BY ends', now(), now()),
  };
}
