import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { localD1 } from '../scripts/d1';
import { handle } from '../server/index';
import { cron } from '../server/index';
import { newSnake, stepSnake, newBlocks, actBlocks, tickBlocks, moveMerge, moveMatch, newMatch, M } from '../shared/games';
import { validAddress } from '../server/features';

const TOKEN = '123:TEST';
export function initData(id: number, start = '', age = 0, token = TOKEN) {
  const p: Record<string, string> = { auth_date: String(Math.floor(Date.now() / 1000) - age), user: JSON.stringify({ id, first_name: 'U' + id }) };
  if (start) p.start_param = start;
  const check = Object.entries(p).map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  return new URLSearchParams({ ...p, hash: createHmac('sha256', key).update(check).digest('hex') }).toString();
}
const env: any = { DB: localD1(), BOT_TOKEN: TOKEN, OWNER_ID: '1', WEBHOOK_SECRET: 's3cret', BOT_USERNAME: 'planb_bot', APP_URL: 'https://x' };
const tgCalls: any[] = [];
globalThis.fetch = (async (url: string, o: any) => {
  const method = String(url).split('/').pop()!; tgCalls.push([method, o?.body && JSON.parse(o.body)]);
  return new Response(JSON.stringify({ ok: true, result: method === 'createInvoiceLink' ? 'https://t.me/$inv' : { status: 'member' } }));
}) as any;
const call = async (id: number, path: string, body: object = {}, start = '', raw?: string) => {
  const r = await handle(new Request('https://x/api/' + path, { method: 'POST', headers: { 'x-init-data': raw ?? initData(id, start) }, body: JSON.stringify(body) }), env);
  return { status: r.status, ...(await r.json() as any) };
};
const sql = (s: string, ...v: any[]) => env.DB.prepare(s).bind(...v).run();
const get = (s: string, ...v: any[]) => env.DB.prepare(s).bind(...v).first();
const hook = (update: object, secret = 's3cret') => handle(new Request('https://x/bot/webhook', { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret }, body: JSON.stringify(update) }), env);

test('авторизация: подделка и просрочка отклоняются', async () => {
  assert.equal((await call(1, 'me', {}, '', initData(1, '', 0, 'other'))).status, 401);
  assert.equal((await call(1, 'me', {}, '', initData(1, '', 90000))).status, 401);
  assert.equal((await call(1, 'me', {}, '', initData(1).replace('U1', 'U2'))).status, 401);
  const me = await call(1, 'me');
  assert.equal(me.status, 200); assert.equal(me.admin, true); assert.equal(me.energy.value, 500);
});

test('админка закрыта для обычных игроков', async () => {
  for (const a of ['dashboard', 'adjust', 'saveConfig', 'withdrawSet']) assert.equal((await call(2, 'admin/' + a)).status, 403);
});

test('daily: один раз, даже при параллельных запросах', async () => {
  const res = await Promise.all([call(2, 'daily'), call(2, 'daily'), call(2, 'daily')]);
  assert.equal(res.filter((r) => r.status === 200).length, 1);
  assert.equal((await call(2, 'me')).balances.PLANB, 10);
  await sql('UPDATE users SET last_claim=last_claim-90000000 WHERE id=2');
  assert.equal((await call(2, 'daily')).streak, 2);
  await sql('UPDATE users SET last_claim=last_claim-200000000 WHERE id=2');
  assert.equal((await call(2, 'daily')).streak, 1);
});

test('merge: сервер ведёт поле, rng скрыт, энергия списывается', async () => {
  const s = await call(3, 'game/merge/state');
  assert.equal(s.state.rng, undefined);
  let moved = 0;
  for (let i = 0; i < 12; i++) { const r = await call(3, 'game/merge/move', { dir: i % 4, score: 999999 }); assert.equal(r.status, 200); moved = r.state.moves; assert.ok(r.state.score < 1000); }
  assert.equal((await call(3, 'me')).energy.value, 500 - moved);
});

test('энергия: нельзя уйти в минус, бонусные ходы тратятся после бесплатных', async () => {
  await sql('UPDATE users SET energy=1, energy_at=? WHERE id=3', Date.now());
  assert.equal((await call(3, 'game/snake/start')).status, 402);
  assert.equal((await call(1, 'admin/adjust', { id: 3, cur: 'MOVES', amount: 30, reason: 'тест', key: 'k1' })).status, 200);
  assert.equal((await call(1, 'admin/adjust', { id: 3, cur: 'MOVES', amount: 30, reason: 'тест', key: 'k1' })).status, 409);
  assert.equal((await call(3, 'game/snake/start')).status, 200);
  const me = await call(3, 'me'); assert.equal(me.energy.value, 0); assert.equal(me.balances.MOVES, 11);
  assert.equal((await call(1, 'admin/adjust', { id: 3, cur: 'MOVES', amount: -999, reason: 'x', key: 'k2' })).status, 409);
});

test('snake и blocks: повтор партии, запрет ускорения и повторной отправки', async () => {
  for (const game of ['snake', 'blocks'] as const) {
    const run = await call(4, `game/${game}/start`);
    const s: any = game === 'snake' ? newSnake(run.seed) : newBlocks(run.seed);
    const log: number[][] = [];
    if (game === 'snake') while (!s.over) stepSnake(s);
    else while (!s.over) { log.push([s.ticks, 4]); actBlocks(s, 4); tickBlocks(s); }
    const body = { id: run.id, inputs: log, ticks: s.ticks, score: 1e9 };
    if (s.ticks > 60) assert.equal((await call(4, `game/${game}/finish`, body)).status, 400);
    await sql('UPDATE runs SET started=started-600000 WHERE id=?', run.id);
    const ok = await call(4, `game/${game}/finish`, body);
    assert.equal(ok.status, 200); assert.equal(ok.score, s.score);
    assert.equal((await call(4, `game/${game}/finish`, body)).status, 409);
    assert.equal((await call(5, `game/${game}/finish`, body)).status, 409);
  }
});

test('tap: ограничение скорости', async () => {
  const a = await call(5, 'game/tap/tap', { count: 100 });
  assert.equal(a.status, 200); assert.equal(a.state.todayTaps, 100);
  const b = await call(5, 'game/tap/tap', { count: 100 });
  assert.ok(b.state.todayTaps <= 106, String(b.state.todayTaps));
  assert.equal((await call(5, 'game/tap/tap', { count: -5 })).status, 400);
});

test('match: уровень проходим, награда один раз', async () => {
  let r = await call(6, 'game/match/state');
  assert.equal(r.state.rng, undefined);
  for (let n = 0; n < 60 && r.state.status === 'play'; n++) {
    let moved = false;
    for (let i = 0; i < M * M && !moved; i++) for (const j of [i + 1, i + M]) {
      const probe = { ...structuredClone(r.state), rng: 1 };
      if (moveMatch(probe, i, j)) { r = await call(6, 'game/match/move', { a: i, b: j }); moved = true; break; }
    }
    assert.ok(moved);
  }
  assert.ok(['won', 'lost'].includes(r.state.status));
});

test('рефералы: бонус только после активности и только один раз', async () => {
  await call(10, 'me'); await call(11, 'me', {}, 'ref_10'); await call(12, 'me', {}, 'ref_12');
  assert.equal((await get('SELECT ref_by r FROM users WHERE id=12')).r, null);
  await call(11, 'me', {}, 'ref_1');
  assert.equal((await get('SELECT ref_by r FROM users WHERE id=11')).r, 10);
  assert.equal((await call(10, 'me')).balances.PLANB, 0);
  await sql('UPDATE users SET actions=50 WHERE id=11');
  await call(11, 'me'); await call(11, 'me');
  assert.equal((await call(10, 'me')).balances.PLANB, 50);
  assert.equal((await call(10, 'friends')).active, 1);
});

test('задания: награда один раз', async () => {
  assert.equal((await call(1, 'admin/taskSave', { title: 'Канал', description: 'd', type: 'channel', target: '@planb', cur: 'PLANB', reward: 25 })).status, 200);
  const id = (await call(7, 'tasks')).rows[0].id;
  const res = await Promise.all([call(7, 'tasks/complete', { id }), call(7, 'tasks/complete', { id })]);
  assert.equal(res.filter((x) => x.status === 200).length, 1);
  assert.equal((await call(7, 'me')).balances.PLANB, 25);
});

test('оплата Stars: подделка не проходит, повтор webhook не удваивает', async () => {
  const before = (await call(8, 'me')).energy.value;
  assert.equal((await call(8, 'shop/buy', { kind: 'plan', item: 'free' })).status, 400);
  await call(8, 'shop/buy', { kind: 'pack', item: 's' });
  await call(8, 'shop/buy', { kind: 'plan', item: 'pro' });
  const orders = tgCalls.filter((x) => x[0] === 'createInvoiceLink').map((x) => x[1].payload);
  const pay = (id: string, stars: number, charge: string) => ({ message: { from: { id: 8 }, chat: { id: 8, type: 'private' }, successful_payment: { invoice_payload: id, total_amount: stars, telegram_payment_charge_id: charge } } });
  assert.equal((await hook(pay(orders[0], 25, 'c1'), 'wrong')).status, 403);
  assert.equal((await hook(pay(orders[0], 1, 'c1'))).status, 400);
  await hook(pay(orders[0], 25, 'c1')); await hook(pay(orders[0], 25, 'c1'));
  await hook(pay(orders[1], 250, 'c2')); await hook(pay(orders[1], 250, 'c2'));
  const me = await call(8, 'me');
  assert.equal(me.balances.MOVES, 200); assert.equal(me.plan, 'pro'); assert.equal(me.energy.value, before + 500);
  await sql('UPDATE users SET plan_until=1 WHERE id=8');
  const after = await call(8, 'me'); assert.equal(after.plan, 'free'); assert.equal(after.energy.value, 500);
});

const tonAddr = 'EQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqB2N';
test('адреса кошельков', () => {
  assert.ok(validAddress(tonAddr, 'ton'));
  assert.ok(!validAddress(tonAddr.replace('D39', 'D38'), 'ton'));
  assert.ok(validAddress('So11111111111111111111111111111111111111112', 'solana'));
  assert.ok(!validAddress(tonAddr, 'solana'));
});

test('вывод: минимум $15, одна заявка, возврат при отказе', async () => {
  await call(9, 'me');
  const req = (amount: number, address = tonAddr) => call(9, 'wallet/withdraw', { amount, address });
  assert.equal((await req(2_000_000)).status, 400); // выключено
  assert.equal((await call(1, 'admin/saveConfig', { patch: { wallet: { enabled: true, bonkUsd: 0.00001 } } })).status, 200);
  assert.equal((await call(1, 'admin/saveConfig', { patch: { wallet: { minUsd: -1 } } })).status, 400);
  await call(1, 'admin/adjust', { id: 9, cur: 'BONK', amount: 4_000_000, reason: 't', key: 'w' });
  assert.equal((await req(1_000_000)).status, 400);
  assert.equal((await req(5_000_000)).status, 409);
  assert.equal((await req(1_600_000, 'abc')).status, 400);
  const res = await Promise.all([req(1_600_000), req(1_600_000)]);
  assert.equal(res.filter((x) => x.status === 200).length, 1);
  assert.equal((await call(9, 'wallet')).balance, 2_400_000);
  const id = (await call(9, 'wallet')).withdrawals[0].id;
  assert.equal((await call(1, 'admin/withdrawSet', { id, status: 'paid', tx: 'x' })).status, 400);
  assert.equal((await call(1, 'admin/withdrawSet', { id, status: 'rejected' })).status, 200);
  assert.equal((await call(1, 'admin/withdrawSet', { id, status: 'rejected' })).status, 400);
  assert.equal((await call(9, 'wallet')).balance, 4_000_000);
});

test('награда за 2048 считается по курсу и соблюдает бюджет', async () => {
  await call(20, 'me');
  await sql("INSERT INTO achievements(user_id,code,at,bonk,planb) VALUES(20,'merge_2048',1,-1,200)");
  assert.equal((await call(20, 'me')).balances.BONK, 500_000);
  await sql("INSERT INTO achievements(user_id,code,at,bonk,planb) VALUES(20,'big',1,5000000,1)");
  assert.equal((await call(20, 'me')).balances.BONK, 500_000);
});

test('рейтинг, турнир, дашборд, cron', async () => {
  assert.ok((await call(1, 'leaderboard', { game: 'all', span: 'week' })).rows.length > 0);
  assert.ok((await call(1, 'leaderboard', { game: 'achievements' })).status === 200);
  await call(1, 'admin/eventCreate', { title: 'T', game: 'snake', hours: 1, cur: 'PLANB', prizes: '100' });
  await sql('UPDATE events SET ends=?, starts=0', Date.now() - 1);
  await cron(env); await cron(env);
  assert.equal((await get("SELECT COUNT(*) n FROM ledger WHERE idem LIKE 'ev:%'")).n, 1);
  const d = await call(1, 'admin/dashboard');
  assert.equal(d.status, 200); assert.ok(d.stats.users > 5); assert.equal(d.stats.stars, 275);
  for (const a of ['config', 'tasks', 'withdrawals', 'events', 'tickets', 'payments', 'admins', 'logs']) assert.equal((await call(1, 'admin/' + a)).status, 200, a);
  assert.equal((await call(1, 'admin/user', { id: 9 })).status, 200);
});

test('число запросов к базе укладывается в лимит бесплатного D1 (50)', async () => {
  const real = env.DB; let n = 0;
  env.DB = { prepare: (s: string) => { n++; return real.prepare(s); }, batch: (x: any) => real.batch(x) };
  for (const [id, path, body] of [[30, 'me', {}], [30, 'game/merge/state', {}], [30, 'game/merge/move', { dir: 0 }], [30, 'game/merge/move', { dir: 1 }], [30, 'game/tap/tap', { count: 5 }], [30, 'me', {}], [30, 'daily', {}]] as const) {
    n = 0; await call(id, path, body); assert.ok(n <= 50, `${path}: ${n}`); console.log(path, n);
  }
  env.DB = real;
});

test('балансы всегда равны сумме журнала', async () => {
  const bad = await get('SELECT COUNT(*) n FROM balances b WHERE amount<>(SELECT COALESCE(SUM(amount),0) FROM ledger l WHERE l.user_id=b.user_id AND l.cur=b.cur)');
  assert.equal(bad.n, 0);
});
