import { newMerge, moveMerge, newMatch, moveMatch, replay } from '../shared/games';
import { Config, DB, Fail, User, q, one, all, must, spend, grant, suspect, now, dayKey } from './core';

const seed = () => crypto.getRandomValues(new Int32Array(1))[0];
function gameCfg(c: Config, id: string) {
  const g = c.games[id];
  if (!g?.on) throw new Fail('Игра временно отключена', 403);
  return g;
}
const score = (db: DB, id: string, uid: number, game: string, v: number) =>
  q(db, 'INSERT INTO scores(id,user_id,game,score,at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET score=MAX(score,excluded.score)', id, uid, game, v, now());
export const best = async (db: DB, uid: number, game: string) =>
  (await one(db, 'SELECT COALESCE(MAX(score),0) s FROM scores WHERE user_id=? AND game=?', uid, game))!.s as number;
const daily = (db: DB, c: Config, u: User) => grant(db, c, u, `daily_play:${dayKey()}`, 'daily_play');

/* Состояние в таблице saves. rng не отдаётся клиенту, чтобы нельзя было предсказать будущее поле. */
type Save = { state: any; ver: number };
async function load(db: DB, uid: number, game: string): Promise<Save | null> {
  const r = await one(db, 'SELECT state,ver FROM saves WHERE user_id=? AND game=?', uid, game);
  return r ? { state: JSON.parse(r.state), ver: r.ver } : null;
}
const store = (db: DB, uid: number, game: string, s: any, ver: number | null) => ver === null
  ? [q(db, 'INSERT INTO saves(user_id,game,state) VALUES(?,?,?)', uid, game, JSON.stringify(s))]
  : [q(db, 'UPDATE saves SET state=?, ver=ver+1 WHERE user_id=? AND game=? AND ver=?', JSON.stringify(s), uid, game, ver), must(db)];
const pub = ({ rng, ...s }: any) => s;

export async function gameApi(db: DB, c: Config, u: User, game: string, action: string, body: any) {
  if (game === 'merge') {
    const save = await load(db, u.id, game);
    if (action === 'state' && save) return { state: pub(save.state), best: await best(db, u.id, game) };
    const g = gameCfg(c, game);
    if (action === 'state' || action === 'new') {
      const s = { ...newMerge(seed()), id: crypto.randomUUID() };
      await db.batch(store(db, u.id, game, s, save?.ver ?? null));
      return { state: pub(s), best: await best(db, u.id, game) };
    }
    if (action !== 'move' || !save) throw new Fail('Начните игру');
    const s = save.state, wasWon = s.won;
    const merged = moveMerge(s, body.dir);
    if (!merged) return { state: pub(s), merged: [], best: await best(db, u.id, game) };
    const stmts = [...(await spend(db, u, c, g.cost)), ...store(db, u.id, game, s, save.ver), score(db, s.id, u.id, game, s.score)];
    if (s.won && !wasWon) stmts.push(q(db, 'UPDATE users SET wins=wins+1 WHERE id=?', u.id));
    if (s.over) stmts.push(q(db, 'UPDATE users SET games=games+1 WHERE id=?', u.id));
    await db.batch(stmts);
    for (const [exp, code] of [[7, 'merge_128'], [9, 'merge_512'], [10, 'merge_1024'], [11, 'merge_2048']] as const)
      if (s.best >= exp) await grant(db, c, u, code);
    await daily(db, c, u);
    return { state: pub(s), merged, best: await best(db, u.id, game) };
  }

  if (game === 'match') {
    const save = await load(db, u.id, game);
    const level = save?.state.unlocked ?? 1;
    if (action === 'state' && save) return { state: pub(save.state) };
    const g = gameCfg(c, game);
    if (action === 'state' || action === 'new') {
      const pick = Math.min(Math.max(1, Math.floor(body.level ?? level)), level);
      const s = { ...newMatch(seed(), pick, g.hard), id: crypto.randomUUID(), unlocked: level };
      await db.batch(store(db, u.id, game, s, save?.ver ?? null));
      return { state: pub(s) };
    }
    if (action !== 'move' || !save) throw new Fail('Начните уровень');
    const s = save.state;
    const frames = moveMatch(s, body.a, body.b);
    if (!frames) return { state: pub(s), frames: [] };
    const stmts = await spend(db, u, c, g.cost);
    if (s.status === 'won') s.unlocked = Math.max(s.unlocked, s.level + 1);
    stmts.push(...store(db, u.id, game, s, save.ver), score(db, s.id, u.id, game, s.score));
    if (s.status !== 'play') stmts.push(q(db, 'UPDATE users SET games=games+1, wins=wins+? WHERE id=?', s.status === 'won' ? 1 : 0, u.id));
    await db.batch(stmts);
    if (s.status === 'won') { await grant(db, c, u, `match_level:${s.level}`, 'match_level'); if (s.level >= 10) await grant(db, c, u, 'match_10'); }
    await daily(db, c, u);
    return { state: pub(s), frames };
  }

  if (game === 'snake' || game === 'blocks') {
    if (action === 'state') return { best: await best(db, u.id, game), cost: c.games[game].cost };
    const g = gameCfg(c, game);
    if (action === 'start') {
      const id = crypto.randomUUID(), sd = seed();
      await db.batch([...(await spend(db, u, c, g.cost)), q(db, 'INSERT INTO runs(id,user_id,game,seed,level,started) VALUES(?,?,?,?,?,?)', id, u.id, game, sd, Math.round(g.hard * 100), now())]);
      return { id, seed: sd, hard: g.hard };
    }
    if (action !== 'finish') throw new Fail('Неизвестное действие');
    const run = await one(db, 'SELECT * FROM runs WHERE id=? AND user_id=? AND game=?', String(body.id), u.id, game);
    if (!run || run.finished) throw new Fail('Партия уже засчитана или не найдена', 409);
    const r = replay(game, run.seed, body.inputs, body.ticks, run.level / 100);
    // Партия не может длиться меньше, чем занимают её тики в реальном времени.
    if (!r || now() - run.started < r.ms * 0.9 - 2000) {
      await suspect(db, u.id, 'replay', { game, ticks: body.ticks, real: now() - run.started }, 3);
      throw new Fail('Результат не прошёл проверку');
    }
    await db.batch([
      q(db, 'UPDATE runs SET finished=1 WHERE id=? AND finished=0', run.id), must(db),
      score(db, run.id, u.id, game, r.score),
      q(db, 'UPDATE users SET games=games+1 WHERE id=?', u.id),
    ]);
    if (game === 'snake') { if (r.score >= 100) await grant(db, c, u, 'snake_100'); if (r.score >= 500) await grant(db, c, u, 'snake_500'); }
    else { if (r.progress >= 10) await grant(db, c, u, 'blocks_10'); if (r.progress >= 50) await grant(db, c, u, 'blocks_50'); }
    if (r.score > 0) await daily(db, c, u);
    return { score: r.score, best: await best(db, u.id, game) };
  }

  if (game === 'tap') {
    const save = await load(db, u.id, game);
    const s = save?.state ?? { points: 0, total: 0, level: 1, boostUntil: 0, boostDay: '', last: 0, today: '', todayTaps: 0 };
    if (s.today !== dayKey()) { s.today = dayKey(); s.todayTaps = 0; }
    const view = () => ({ state: { ...s, upgradeCost: 500 * s.level * s.level, power: s.level * (s.boostUntil > now() ? 2 : 1) } });
    if (action === 'state') return view();
    const g = gameCfg(c, game);
    if (action === 'upgrade') {
      const cost = 500 * s.level * s.level;
      if (s.level >= 20 || s.points < cost) throw new Fail('Недостаточно очков');
      s.points -= cost; s.level++;
    } else if (action === 'boost') {
      if (s.boostDay === dayKey()) throw new Fail('Бонус уже использован сегодня');
      s.boostDay = dayKey(); s.boostUntil = now() + 60_000;
    } else if (action === 'tap') {
      const n = body.count;
      if (!Number.isInteger(n) || n < 1 || n > 100) throw new Fail('Некорректный запрос');
      // не больше ~14 нажатий в секунду с прошлой пачки
      const allowed = Math.min(100, Math.floor(((now() - s.last) / 1000) * 14) + 5);
      if (n > allowed + 10) await suspect(db, u.id, 'tap_rate', { n, allowed });
      const gaps: number[] = Array.isArray(body.gaps) ? body.gaps.slice(0, 100) : [];
      if (gaps.length > 30 && new Set(gaps.map((x) => Math.round(x / 3))).size <= 2) await suspect(db, u.id, 'tap_robot', gaps.slice(0, 10));
      const count = Math.min(n, allowed);
      if (count < 1) return view();
      const spendStmts = await spend(db, u, c, count * g.cost, count);
      const gain = count * s.level * (s.boostUntil > now() ? 2 : 1);
      s.points += gain; s.total += gain; s.todayTaps += count; s.last = now();
      await db.batch([...spendStmts, ...store(db, u.id, game, s, save?.ver ?? null), score(db, `tap:${u.id}:${dayKey()}`, u.id, game, s.todayTaps * 1)]);
      for (const t of [1000, 10000, 100000]) if (s.total >= t) await grant(db, c, u, `tap_${t}`);
      await daily(db, c, u);
      return view();
    } else throw new Fail('Неизвестное действие');
    await db.batch(store(db, u.id, game, s, save?.ver ?? null));
    return view();
  }
  throw new Fail('Игра не найдена', 404);
}

export const gameStats = (db: DB) => all(db, 'SELECT game, COUNT(*) sessions, MAX(score) best, COUNT(DISTINCT user_id) players FROM scores GROUP BY game');
