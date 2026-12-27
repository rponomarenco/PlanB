import { Env, Fail, config, verifyInitData, limit, settle, all, one, q, now, tg, saveConfig, balances, energyOf, DAY } from './core';
import { gameApi } from './games';
import * as F from './features';
import { adminApi } from './admin';

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  try {
    if (url.pathname === '/bot/webhook') return await webhook(req, env);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS ? env.ASSETS.fetch(req) : json({ error: 'not found' }, 404);
    if (req.method !== 'POST') throw new Fail('POST only', 405);
    const auth = await verifyInitData(req.headers.get('x-init-data') ?? '', env.BOT_TOKEN);
    const db = env.DB, c = await config(db), path = url.pathname.slice(5);
    await limit(db, `u${auth.user.id}`, 240, 60_000);
    const u = await F.register(db, c, auth.user, auth.start);
    const raw = await req.text();
    if (raw.length > 200_000) throw new Fail('Слишком большой запрос', 413);
    let b: any = {};
    try { b = raw ? JSON.parse(raw) : {}; } catch { throw new Fail('Некорректный запрос'); }
    const [root, a1, a2] = path.split('/');
    let out: any;
    if (root === 'me') out = {};
    else if (root === 'game') out = await gameApi(db, c, u, a1, a2, b);
    else if (root === 'daily') out = await F.claimDaily(db, c, u);
    else if (root === 'friends') out = await F.friends(db, env, c, u);
    else if (root === 'tasks') out = a1 === 'complete' ? await F.completeTask(db, env, c, u, Number(b.id)) : { rows: await F.tasks(db, c, u) };
    else if (root === 'shop') out = a1 === 'buy' ? await F.buy(db, env, c, u, String(b.kind), String(b.item))
      : { plans: c.plans, packs: c.packs, payments: await all(db, "SELECT kind,item,stars,status,paid_at at FROM orders WHERE user_id=? AND status<>'new' ORDER BY paid_at DESC LIMIT 30", u.id) };
    else if (root === 'wallet') out = a1 === 'withdraw' ? await F.withdraw(db, c, u, Number(b.amount), b.address) : await F.wallet(db, c, u);
    else if (root === 'leaderboard') out = await F.leaderboard(db, c, u.id, String(b.game ?? 'all'), String(b.span ?? 'all'));
    else if (root === 'profile') out = {
      achievements: await all(db, 'SELECT code,at,paid,bonk,planb FROM achievements WHERE user_id=? ORDER BY at DESC LIMIT 60', u.id),
      records: await all(db, 'SELECT game, MAX(score) score FROM scores WHERE user_id=? GROUP BY game', u.id),
      ledger: await all(db, 'SELECT cur,amount,reason,at FROM ledger WHERE user_id=? ORDER BY id DESC LIMIT 50', u.id),
      tickets: await all(db, 'SELECT text,reply,at FROM tickets WHERE user_id=? ORDER BY id DESC LIMIT 10', u.id),
    };
    else if (root === 'support') {
      const text = String(b.text ?? '').trim().slice(0, 1000);
      if (text.length < 5) throw new Fail('Опишите проблему подробнее');
      await limit(db, `sup${u.id}`, 3, 3_600_000);
      await q(db, 'INSERT INTO tickets(user_id,text,at) VALUES(?,?,?)', u.id, text, now()).run();
      out = { ok: true };
    }
    else if (root === 'admin') out = await adminApi(db, env, c, u, a1, b);
    else throw new Fail('Не найдено', 404);
    if (root === 'game' || root === 'me') {
      await F.qualifyReferral(db, c, u.id);
      const rewards = await settle(db, c, u.id);
      if (root === 'me') out = await F.me(db, env, c, (await one(db, 'SELECT * FROM users WHERE id=?', u.id))!);
      out.rewards = rewards;
      if (root === 'game') { const fresh = (await one(db, 'SELECT * FROM users WHERE id=?', u.id))!; out.wallet = { balances: await balances(db, u.id), energy: energyOf(fresh, c) }; }
    }
    return json(out);
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.message }, e.status);
    if (/constraint|CHECK|UNIQUE/i.test(String(e))) return json({ error: 'Действие уже обработано, обновите экран' }, 409);
    console.error(e);
    return json({ error: 'Ошибка сервера' }, 500);
  }
}

async function webhook(req: Request, env: Env) {
  if (!env.WEBHOOK_SECRET || req.headers.get('x-telegram-bot-api-secret-token') !== env.WEBHOOK_SECRET) return json({ error: 'forbidden' }, 403);
  const up: any = await req.json();
  if (up.pre_checkout_query) {
    const p = up.pre_checkout_query;
    const o = await one(env.DB, "SELECT * FROM orders WHERE id=? AND status='new'", p.invoice_payload);
    const ok = !!o && o.user_id === p.from.id && o.stars === p.total_amount && p.currency === 'XTR' && now() - o.at < DAY;
    await tg(env, 'answerPreCheckoutQuery', { pre_checkout_query_id: p.id, ok, ...(ok ? {} : { error_message: 'Счёт устарел, создайте новый в магазине' }) });
    return json({ ok: true });
  }
  const m = up.message;
  if (m?.successful_payment) {
    const p = m.successful_payment;
    await F.fulfil(env.DB, await config(env.DB), p.invoice_payload, m.from.id, p.total_amount, p.telegram_payment_charge_id);
  } else if (m?.text && m.chat.type === 'private') {
    const [cmd, arg] = m.text.split(' ');
    const open = (text: string, start = '') => tg(env, 'sendMessage', { chat_id: m.chat.id, text,
      reply_markup: { inline_keyboard: [[{ text: '🚀 Открыть PLANB', web_app: { url: env.APP_URL + (start ? `?ref=${start}` : '') } }]] } });
    if (cmd === '/start') {
      // реферал по обычной ссылке ?start= фиксируется до открытия приложения
      if (arg?.startsWith('ref_')) await F.register(env.DB, await config(env.DB), m.from, arg).catch(() => {});
      await open('Добро пожаловать в PLANB! Игры, задания и ежедневные награды.');
    } else if (cmd === '/terms') await open('PLANB и BONK в приложении — игровые баллы. Заработок и листинг не гарантируются. Награды и выводы зависят от бюджета проекта. Накрутка ведёт к блокировке. Покупки за Stars — цифровые услуги внутри игры.');
    else if (cmd === '/paysupport' || cmd === '/support') await open('Вопросы по оплате и аккаунту: откройте приложение → Профиль → Поддержка. Мы ответим в этом чате.');
  }
  return json({ ok: true });
}

/** Раз в час: курс BONK, закрытие турниров, чистка лимитов. */
export async function cron(env: Env) {
  const db = env.DB, c = await config(db);
  await q(db, 'DELETE FROM rate WHERE exp<?', now()).run();
  if (c.wallet.autoPrice) {
    try {
      const r: any = await (await fetch('https://api.coingecko.com/api/v3/simple/price?ids=bonk&vs_currencies=usd', { headers: { 'user-agent': 'planb' } })).json();
      const p = Number(r?.bonk?.usd), old = c.wallet.bonkUsd;
      // защита от мусорного ответа: скачок в 3 раза требует ручного подтверждения
      if (p > 0 && (!old || (p / old < 3 && old / p < 3))) await saveConfig(db, { wallet: { bonkUsd: p, priceAt: now() } });
    } catch (e) { console.error('price', e); }
  }
  for (const e of await all(db, 'SELECT id FROM events WHERE done=0 AND ends<?', now())) await F.finishEvent(db, c, e.id).catch(console.error);
}

export default {
  fetch: handle,
  scheduled: (_: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) => ctx.waitUntil(cron(env)),
};
