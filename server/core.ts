export interface Stmt { bind(...v: unknown[]): Stmt; first<T = any>(): Promise<T | null>; all<T = any>(): Promise<{ results: T[] }>; run(): Promise<any> }
export interface DB { prepare(sql: string): Stmt; batch(s: Stmt[]): Promise<any[]> }
export interface Env { DB: DB; BOT_TOKEN: string; OWNER_ID: string; WEBHOOK_SECRET: string; BOT_USERNAME: string; APP_URL: string; ASSETS?: { fetch(r: Request): Promise<Response> } }

export class Fail extends Error { status: number; constructor(msg: string, status = 400) { super(msg); this.status = status; } }
export const now = () => Date.now();
export const DAY = 86_400_000;
export const dayKey = (t = now()) => new Date(t).toISOString().slice(0, 10);
export const q = (db: DB, sql: string, ...v: unknown[]) => db.prepare(sql).bind(...v);
export const all = async <T = any>(db: DB, sql: string, ...v: unknown[]) => (await q(db, sql, ...v).all<T>()).results;
export const one = <T = any>(db: DB, sql: string, ...v: unknown[]) => q(db, sql, ...v).first<T>();
/** Ставится сразу после UPDATE: если он никого не изменил, весь batch откатывается. */
export const must = (db: DB) => db.prepare('INSERT INTO guard(ok) SELECT 0 WHERE changes()=0');
export const isConflict = (e: unknown) => /constraint|UNIQUE|CHECK/i.test(String((e as Error)?.message ?? e));

export const DEFAULTS = {
  energy: { daily: 500, mode: 'daily' as 'daily' | 'rate', perMinute: 1, regen: true },
  games: {
    merge: { on: true, cost: 1, hard: 1 }, tap: { on: true, cost: 1, hard: 1 }, match: { on: true, cost: 3, hard: 1 },
    snake: { on: true, cost: 20, hard: 1 }, blocks: { on: true, cost: 25, hard: 1 },
  } as Record<string, { on: boolean; cost: number; hard: number }>,
  // BONK и PLANB за достижения (целые единицы)
  rewards: {
    merge_128: [500, 5], merge_512: [3000, 15], merge_1024: [15000, 40], merge_2048: [0, 200],
    tap_1000: [500, 5], tap_10000: [4000, 20], tap_100000: [20000, 80],
    match_level: [200, 3], match_10: [8000, 40],
    snake_100: [500, 5], snake_500: [5000, 25],
    blocks_10: [800, 8], blocks_50: [8000, 40],
    daily_play: [100, 2],
  } as Record<string, number[]>,
  win2048Usd: 5,
  budget: { dailyBonk: 2_000_000, userDailyBonk: 600_000 },
  daily: { base: 10, perStreak: 2, maxBonus: 40, week: 50 },
  referral: { inviter: [1000, 50], friend: [500, 20], level2: [200, 10], activeAfter: 50, milestones: [{ n: 5, bonk: 5000, planb: 100 }, { n: 25, bonk: 30000, planb: 600 }] },
  wallet: { enabled: false, network: 'ton' as 'ton' | 'solana', minUsd: 15, feeBonk: 10000, bonkUsd: 0, priceAt: 0, autoPrice: true },
  plans: {
    free: { name: 'FREE', on: true, stars: 0, days: 0, energy: 0, mult: 1, perks: ['500 ходов каждый день', 'Базовые награды', 'Все игры'] },
    pro: { name: 'PRO', on: true, stars: 250, days: 30, energy: 500, mult: 1.25, perks: ['+500 к дневной энергии', '+25% к PLANB', 'Задания PRO'] },
    vip: { name: 'VIP', on: true, stars: 600, days: 30, energy: 1500, mult: 1.5, perks: ['+1500 к дневной энергии', '+50% к PLANB', 'Задания VIP и PRO'] },
  } as Record<string, { name: string; on: boolean; stars: number; days: number; energy: number; mult: number; perks: string[] }>,
  packs: { s: { moves: 200, stars: 25, on: true }, m: { moves: 1000, stars: 100, on: true }, l: { moves: 3000, stars: 250, on: true } } as Record<string, { moves: number; stars: number; on: boolean }>,
  riskLimit: 10,
};
export type Config = typeof DEFAULTS;

const merge = (a: any, b: any): any => (b && typeof b === 'object' && !Array.isArray(b) && a && typeof a === 'object' && !Array.isArray(a))
  ? Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, k in b ? merge(a[k], b[k]) : a[k]])) : b;
export async function config(db: DB): Promise<Config> {
  const row = await one(db, 'SELECT json FROM settings WHERE id=1');
  return row ? merge(DEFAULTS, JSON.parse(row.json)) : structuredClone(DEFAULTS);
}
export async function saveConfig(db: DB, patch: object) {
  const next = merge(await config(db), patch);
  await q(db, 'INSERT INTO settings(id,json) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json', JSON.stringify(next)).run();
  return next as Config;
}

/* ---------- Telegram initData ---------- */
const enc = new TextEncoder();
async function hmac(key: ArrayBuffer | Uint8Array, data: string) {
  const k = await crypto.subtle.importKey('raw', key as any, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(data));
}
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
export async function verifyInitData(initData: string, token: string, maxAgeSec = 86400) {
  const p = new URLSearchParams(initData);
  const hash = p.get('hash') ?? '';
  p.delete('hash');
  const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const expect = hex(await hmac(await hmac(enc.encode('WebAppData'), token), check));
  let diff = expect.length ^ hash.length;
  for (let i = 0; i < expect.length; i++) diff |= expect.charCodeAt(i) ^ (hash.charCodeAt(i) || 0);
  const age = now() / 1000 - Number(p.get('auth_date'));
  if (diff || !token || !(age < maxAgeSec)) throw new Fail('Откройте приложение заново из Telegram', 401);
  const user = JSON.parse(p.get('user') || 'null');
  if (!user?.id) throw new Fail('Нет данных пользователя', 401);
  return { user: user as { id: number; username?: string; first_name?: string; photo_url?: string }, start: p.get('start_param') ?? '' };
}

export async function limit(db: DB, key: string, max: number, windowMs: number) {
  const k = `${key}:${Math.floor(now() / windowMs)}`;
  const r = await one(db, 'INSERT INTO rate(k,n,exp) VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET n=n+1 RETURNING n', k, now() + windowMs);
  if (r!.n > max) throw new Fail('Слишком часто. Подождите немного', 429);
}
export async function suspect(db: DB, uid: number, kind: string, data: unknown, weight = 1) {
  await db.batch([
    q(db, 'INSERT INTO suspicious(user_id,kind,data,at) VALUES(?,?,?,?)', uid, kind, JSON.stringify(data).slice(0, 500), now()),
    q(db, 'UPDATE users SET risk=risk+? WHERE id=?', weight, uid),
  ]);
}

/* ---------- Учёт: единственный путь изменения балансов ---------- */
export type Cur = 'BONK' | 'PLANB' | 'MOVES';
export function entry(db: DB, uid: number, cur: Cur, amount: number, reason: string, idem: string): Stmt[] {
  if (!Number.isSafeInteger(amount)) throw new Fail('Некорректная сумма');
  return [
    q(db, 'INSERT INTO ledger(user_id,cur,amount,reason,idem,at) VALUES(?,?,?,?,?,?)', uid, cur, amount, reason, idem, now()),
    q(db, 'INSERT OR IGNORE INTO balances(user_id,cur,amount) VALUES(?,?,0)', uid, cur),
    q(db, 'UPDATE balances SET amount=amount+? WHERE user_id=? AND cur=?', amount, uid, cur),
  ];
}
export async function balances(db: DB, uid: number) {
  const out = { BONK: 0, PLANB: 0, MOVES: 0 };
  for (const r of await all(db, 'SELECT cur,amount FROM balances WHERE user_id=?', uid)) (out as any)[r.cur] = r.amount;
  return out;
}

/* ---------- Пользователь, тариф, энергия ---------- */
export type User = { id: number; username: string; first_name: string; photo: string; created: number; energy: number; energy_at: number; ver: number; plan: string; plan_until: number; streak: number; last_claim: number; ref_by: number | null; ref_qualified: number; actions: number; xp: number; games: number; wins: number; risk: number; banned: number };
export const planOf = (u: User, c: Config) => (u.plan !== 'free' && u.plan_until > now() && c.plans[u.plan]) ? u.plan : 'free';
export function energyOf(u: User, c: Config, t = now()) {
  const max = c.energy.daily + c.plans[planOf(u, c)].energy;
  let value = u.energy, at = u.energy_at, nextAt = 0;
  if (c.energy.regen) {
    if (c.energy.mode === 'daily') {
      if (dayKey(t) !== dayKey(at)) { value = Math.max(value, max); at = t; }
      nextAt = Math.floor(t / DAY + 1) * DAY;
    } else {
      const step = 60_000 / Math.max(0.01, c.energy.perMinute);
      const n = Math.floor((t - at) / step);
      if (value >= max) at = t; else { value = Math.min(max, value + n); at = value >= max ? t : at + n * step; }
      nextAt = value >= max ? 0 : at + step;
    }
  }
  return { value: Math.min(value, max), max, at: Math.floor(at), nextAt: Math.floor(nextAt) };
}
/** Списание ходов: сначала бесплатные, затем купленные/бонусные. Возвращает операторы для batch. */
export async function spend(db: DB, u: User, c: Config, cost: number, actions = 1): Promise<Stmt[]> {
  const e = energyOf(u, c);
  const free = Math.min(e.value, cost), extra = cost - free;
  if (extra > 0 && (await balances(db, u.id)).MOVES < extra) throw new Fail('Ходы закончились. Дождитесь восстановления или купите в магазине', 402);
  const out = [
    q(db, 'UPDATE users SET energy=?, energy_at=?, ver=ver+1, actions=actions+?, xp=xp+? WHERE id=? AND ver=?', e.value - free, e.at, actions, cost, u.id, u.ver), must(db),
  ];
  if (extra > 0) out.push(...entry(db, u.id, 'MOVES', -extra, 'Ходы в игре', `mv:${u.id}:${u.ver}`));
  return out;
}

/* ---------- Награды ---------- */
export async function grant(db: DB, c: Config, u: User, code: string, rewardKey = code) {
  let [bonk, planb] = c.rewards[rewardKey] ?? [0, 0];
  if (rewardKey === 'merge_2048' && c.win2048Usd > 0) bonk = -1; // -1: сумма считается по курсу в момент выплаты
  planb = Math.floor(planb * c.plans[planOf(u, c)].mult);
  await q(db, 'INSERT OR IGNORE INTO achievements(user_id,code,at,bonk,planb) VALUES(?,?,?,?,?)', u.id, code, now(), bonk, planb).run();
}
const NAMES: Record<string, string> = { merge: 'BONK MERGE', tap: 'BONK TAP', match: 'CRYPTO MATCH', snake: 'BONK SNAKE', blocks: 'BONK BLOCKS' };
export const title = (code: string) => {
  if (code.startsWith('daily_play')) return 'Игра дня';
  if (code.startsWith('match_level:')) return `CRYPTO MATCH: уровень ${code.split(':')[1]}`;
  const [game, n] = code.split('_');
  return `${NAMES[game] ?? game}: ${n}`;
};

/** Выплата открытых достижений. BONK ограничен общим и личным дневным бюджетом: не поместилось — выплатится позже. */
export async function settle(db: DB, c: Config, uid: number) {
  const u = await one<User>(db, 'SELECT * FROM users WHERE id=?', uid);
  if (!u || u.banned || u.risk >= c.riskLimit) return [];
  const paid: { code: string; bonk: number; planb: number }[] = [];
  for (const a of await all(db, 'SELECT * FROM achievements WHERE user_id=? AND paid=0 LIMIT 3', uid)) {
    const day = dayKey();
    const got = (await one(db, "SELECT COALESCE(SUM(amount),0) s FROM ledger WHERE user_id=? AND cur='BONK' AND idem LIKE 'ach:%' AND at>=?", uid, Date.parse(day)))!.s;
    if (a.bonk < 0) {
      if (!(c.wallet.bonkUsd > 0 && now() - c.wallet.priceAt < 2 * DAY)) continue; // нет свежего курса — ждём
      a.bonk = Math.round(c.win2048Usd / c.wallet.bonkUsd);
    }
    // одна крупная награда в день разрешена, даже если она больше личного лимита (общий бюджет всё равно действует)
    if (a.bonk > 0 && got > 0 && got + a.bonk > c.budget.userDailyBonk) continue;
    const s = [q(db, 'UPDATE achievements SET paid=1 WHERE user_id=? AND code=? AND paid=0', uid, a.code), must(db)];
    if (a.bonk > 0) s.push(
      q(db, 'INSERT OR IGNORE INTO budget(day,spent,cap) VALUES(?,0,?)', day, c.budget.dailyBonk),
      q(db, 'UPDATE budget SET cap=MAX(spent,?), spent=spent+? WHERE day=? AND spent+?<=?', c.budget.dailyBonk, a.bonk, day, a.bonk, c.budget.dailyBonk), must(db),
      ...entry(db, uid, 'BONK', a.bonk, title(a.code), `ach:${uid}:${a.code}:b`));
    if (a.planb > 0) s.push(...entry(db, uid, 'PLANB', a.planb, title(a.code), `ach:${uid}:${a.code}:p`));
    try { await db.batch(s); paid.push({ code: a.code, bonk: a.bonk, planb: a.planb }); }
    catch (e) { if (!isConflict(e)) throw e; }
  }
  return paid;
}

export async function tg(env: Env, method: string, body: object) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j: any = await r.json();
  if (!j.ok) throw new Fail('Telegram: ' + j.description, 502);
  return j.result;
}
