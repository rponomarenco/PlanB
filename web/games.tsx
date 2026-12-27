import { useEffect, useRef, useState } from 'react';
import { M, SW, SH, BW, BH, BLOCK_MS, newSnake, stepSnake, snakeMs, newBlocks, actBlocks, tickBlocks, type Snake, type Blocks } from '../shared/games';
import { api, useApp, haptic, fmt, useNow, left, Coin, Page, Loading } from './ui';

export const GAMES = [
  { id: 'merge', name: 'BONK MERGE', icon: '🧬', desc: 'Объединяй монеты и дойди до 2048', rules: 'Свайпайте поле. Две одинаковые монеты сливаются в монету выше уровнем. Цель — монета PLANB (2048).', goals: '128 · 512 · 1024 · 2048' },
  { id: 'tap', name: 'BONK TAP', icon: '👆', desc: 'Кликер с улучшениями и бустом', rules: 'Нажимайте на монету. Очки тратятся на силу нажатия. Раз в день доступен буст x2 на минуту.', goals: '1 000 · 10 000 · 100 000 очков' },
  { id: 'match', name: 'CRYPTO MATCH', icon: '💎', desc: 'Три в ряд: уровни и комбо', rules: 'Меняйте соседние монеты местами. 4 в ряд сжигают всю линию. Наберите цель, пока не кончились ходы уровня.', goals: 'Каждый уровень · 10-й уровень' },
  { id: 'snake', name: 'BONK SNAKE', icon: '🐍', desc: 'Классика со свайпами и золотом', rules: 'Свайп меняет направление. Каждая 5-я монета вызывает золотую (+50), она скоро исчезает.', goals: '100 · 500 очков' },
  { id: 'blocks', name: 'BONK BLOCKS', icon: '🧱', desc: 'Падающие блоки и линии', rules: 'Собирайте горизонтальные линии. Чем больше линий сразу, тем больше очков. Скорость растёт.', goals: '10 · 50 линий за партию' },
];

export function GameList() {
  const { me, go } = useApp();
  return <Page title="Игры">
    {GAMES.map((g) => { const c = me.games[g.id]; return <button key={g.id} disabled={!c.on} onClick={() => go('game:' + g.id)} className="card flex items-center gap-4 text-left text-white disabled:opacity-40">
      <span className="text-3xl w-14 h-14 grid place-items-center rounded-2xl bg-violet-500/20">{g.icon}</span>
      <span className="flex-1"><b className="block">{g.name}</b><span className="muted block">{g.desc}</span><span className="text-xs gold">{c.on ? `${c.cost} ⚡ за ${g.id === 'snake' || g.id === 'blocks' ? 'партию' : g.id === 'tap' ? 'нажатие' : 'ход'}` : 'Временно отключена'}</span></span>
      <span className="text-xl">›</span>
    </button>; })}
  </Page>;
}

export const Energy = () => {
  const { me } = useApp(); const now = useNow();
  const e = me.energy;
  return <div className="card !py-3">
    <div className="flex justify-between text-sm font-bold"><span>⚡ {fmt(e.value)} / {fmt(e.max)}{me.balances.MOVES > 0 && <span className="gold"> +{fmt(me.balances.MOVES)}</span>}</span>
      <span className="muted">{e.nextAt > now ? 'восстановление ' + left(e.nextAt, now) : ''}</span></div>
    <div className="bar mt-2"><i style={{ width: Math.min(100, (e.value / e.max) * 100) + '%' }} /></div>
  </div>;
};

export function Game({ id }: { id: string }) {
  const g = GAMES.find((x) => x.id === id)!;
  const [help, setHelp] = useState(false);
  const C = { merge: MergeGame, tap: TapGame, match: MatchGame, snake: Arcade, blocks: Arcade }[id]!;
  return <Page title={g.name} back="games" right={<button className="btn btn-ghost btn-sm" onClick={() => setHelp(!help)}>?</button>}>
    {help && <div className="card in"><p className="m-0">{g.rules}</p><p className="muted mb-0">Достижения: {g.goals}</p></div>}
    <Energy />
    <C key={id} id={id} />
  </Page>;
}

/* свайп/клавиши → 0↑ 1→ 2↓ 3← */
function useSwipe(on: (d: number) => void) {
  const start = useRef<[number, number] | null>(null), cb = useRef(on); cb.current = on;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { const d = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].indexOf(e.key); if (d >= 0) { e.preventDefault(); cb.current(d); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  return {
    onPointerDown: (e: any) => { start.current = [e.clientX, e.clientY]; e.currentTarget.setPointerCapture(e.pointerId); },
    onPointerUp: (e: any) => {
      if (!start.current) return;
      const dx = e.clientX - start.current[0], dy = e.clientY - start.current[1]; start.current = null;
      if (Math.max(Math.abs(dx), Math.abs(dy)) > 18) cb.current(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0);
    },
  };
}
const Stat = ({ l, v }: { l: string; v: any }) => <div className="card !p-3 text-center flex-1"><div className="muted">{l}</div><div className="font-extrabold text-lg">{v}</div></div>;

/* ---------- MERGE ---------- */
const LADDER: [string, string, string][] = [['', '', ''], ['#9aa4b8', '#475067', '•'], ['#6ee7b7', '#047857', '₳'], ['#7dd3fc', '#0369a1', '◈'], ['#a5b4fc', '#4338ca', 'Ł'],
  ['#f9a8d4', '#be185d', '✦'], ['#fda4af', '#be123c', 'Ð'], ['#fdba74', '#c2410c', '₮'], ['#c4b5fd', '#6d28d9', 'Ξ'], ['#fcd34d', '#b45309', '₿'], ['#ffc94d', '#d9600f', '🐶'], ['#d8a6ff', '#6b11d6', 'B']];
function MergeGame() {
  const { toast, patch } = useApp();
  const [d, setD] = useState<any>(null), [merged, setMerged] = useState<number[]>([]), [win, setWin] = useState(false), busy = useRef(false);
  const call = async (action: string, body = {}) => {
    if (busy.current) return; busy.current = true;
    try {
      const r = await api('game/merge/' + action, body);
      if (r.state.won && d && !d.state.won) { setWin(true); haptic('success'); }
      setD(r); setMerged(r.merged ?? []); patch(r); if (r.merged?.length) haptic('medium');
    } catch (e: any) { toast(e.message); } finally { busy.current = false; }
  };
  useEffect(() => { call('state'); }, []);
  const swipe = useSwipe((dir) => d && !d.state.over && call('move', { dir }));
  if (!d) return <Loading />;
  const s = d.state;
  return <>
    <div className="flex gap-2"><Stat l="Очки" v={fmt(s.score)} /><Stat l="Рекорд" v={fmt(d.best)} /><button className="btn btn-sm" onClick={() => confirm('Начать новую игру?') && call('new')}>Новая</button></div>
    <div className="board grid-cols-4" {...swipe}>{s.b.map((v: number, i: number) => <div key={i} className="tile">
      {v > 0 && <Coin key={`${i}-${v}-${s.moves * +merged.includes(i)}`} size={58} className={'pop ' + (v >= 9 ? 'halo' : '')} colors={[LADDER[Math.min(v, 11)][0], LADDER[Math.min(v, 11)][1]]}
        label={<span className="text-center">{LADDER[Math.min(v, 11)][2]}<span className="block text-[10px] mt-0.5">{2 ** v}</span></span>} />}
    </div>)}</div>
    {s.over && <div className="card text-center"><b>Ходов на поле нет</b><button className="btn mt-3 w-full" onClick={() => call('new')}>Новая игра</button></div>}
    {win && <div className="shade" onClick={() => setWin(false)}><div className="in"><Coin size={140} className="float halo" /><h1 className="mt-6 gold">2048! Победа</h1><p className="muted">Награда начисляется при наличии бюджета. Можно играть дальше.</p><button className="btn">Продолжить</button></div></div>}
  </>;
}

/* ---------- TAP ---------- */
function TapGame() {
  const { toast, patch } = useApp();
  const [s, setS] = useState<any>(null), [pend, setPend] = useState(0), [flies, setFlies] = useState<any[]>([]);
  const q = useRef({ n: 0, gaps: [] as number[], last: 0, busy: false }), now = useNow(500);
  const call = async (action: string, body = {}) => {
    try { const r = await api('game/tap/' + action, body); setS(r.state); patch(r); } catch (e: any) { toast(e.message); }
  };
  const flush = async () => {
    const x = q.current; if (x.busy || !x.n) return;
    x.busy = true; const count = Math.min(100, x.n), gaps = x.gaps.splice(0, 100); x.n -= count;
    await call('tap', { count, gaps }); setPend(x.n); x.busy = false;
  };
  useEffect(() => { call('state'); const i = setInterval(flush, 4000); return () => { clearInterval(i); flush(); }; }, []);
  if (!s) return <Loading />;
  const power = s.level * (s.boostUntil > now ? 2 : 1);
  const tap = (e: any) => {
    const x = q.current, t = performance.now(); if (x.last && t - x.last < 2000) x.gaps.push(Math.round(t - x.last)); x.last = t; x.n++; setPend(x.n); haptic();
    const id = t + Math.random(); setFlies((f) => [...f.slice(-12), { id, x: e.clientX, y: e.clientY - 30 }]); setTimeout(() => setFlies((f) => f.filter((y) => y.id !== id)), 800);
  };
  return <>
    <div className="text-center"><div className="muted">Очки</div><div className="text-4xl font-black gold">{fmt(s.points + pend * power)}</div></div>
    <div className="grid place-items-center py-4"><button className="bg-transparent border-0 p-0 active:scale-95 transition-transform touch-none halo" onPointerDown={tap} aria-label="Тап"><Coin kind="bonk" size={220} /></button></div>
    {flies.map((f) => <span key={f.id} className="fly" style={{ left: f.x, top: f.y }}>+{power}</span>)}
    <div className="flex gap-2">
      <button className="btn flex-1" disabled={s.points < s.upgradeCost || s.level >= 20} onClick={() => call('upgrade')}>Сила {s.level}<div className="text-xs font-normal">{fmt(s.upgradeCost)} очков</div></button>
      <button className="btn btn-gold flex-1" disabled={s.boostDay === s.today} onClick={() => call('boost')}>Буст x2<div className="text-xs font-normal">{s.boostUntil > now ? left(s.boostUntil, now) : s.boostDay === s.today ? 'завтра' : '60 секунд'}</div></button>
    </div>
    <div className="card muted">Сегодня нажатий: <b className="text-white">{fmt(s.todayTaps)}</b> · всего очков заработано: <b className="text-white">{fmt(s.total)}</b></div>
  </>;
}

/* ---------- MATCH ---------- */
const GEMS: [string, string, string][] = [['#fcd34d', '#b45309', '₿'], ['#c4b5fd', '#6d28d9', 'Ξ'], ['#6ee7b7', '#047857', '₮'], ['#7dd3fc', '#0369a1', '◈'], ['#fda4af', '#be123c', 'Ð'], ['#e2e8f0', '#64748b', 'Ł']];
function MatchGame() {
  const { toast, patch } = useApp();
  const [s, setS] = useState<any>(null), [board, setBoard] = useState<number[]>([]), [sel, setSel] = useState<number | null>(null), busy = useRef(false), down = useRef<number | null>(null);
  const call = async (action: string, body = {}) => {
    if (busy.current) return; busy.current = true;
    try {
      const r = await api('game/match/' + action, body);
      if (action === 'move' && !r.frames.length) haptic('error');
      for (const f of r.frames ?? []) { setBoard(f); haptic(); await new Promise((ok) => setTimeout(ok, 220)); }
      setS(r.state); setBoard(r.state.b); patch(r);
    } catch (e: any) { toast(e.message); } finally { busy.current = false; }
  };
  useEffect(() => { call('state'); }, []);
  if (!s) return <Loading />;
  const move = (a: number, b: number) => { setSel(null); call('move', { a, b }); };
  const pick = (i: number) => {
    if (sel !== null && Math.abs((sel % M) - (i % M)) + Math.abs(Math.floor(sel / M) - Math.floor(i / M)) === 1) move(sel, i); else setSel(i);
  };
  return <>
    <div className="flex gap-2"><Stat l="Уровень" v={s.level} /><Stat l="Цель" v={`${fmt(s.score)}/${fmt(s.target)}`} /><Stat l="Ходы" v={s.moves} /></div>
    <div className="bar"><i style={{ width: Math.min(100, (s.score / s.target) * 100) + '%' }} /></div>
    <div className="board !gap-1 !p-2" style={{ gridTemplateColumns: `repeat(${M},1fr)` }}>{board.map((v, i) => <button key={i} className={'tile ' + (sel === i ? '!bg-violet-500/60' : '')}
      onPointerDown={(e) => { down.current = i; (e.target as Element).releasePointerCapture?.(e.pointerId); }}
      onPointerUp={() => { const a = down.current; down.current = null; if (a === null) return; if (a === i) pick(i); else { const dx = (i % M) - (a % M), dy = Math.floor(i / M) - Math.floor(a / M); move(a, Math.abs(dx) > Math.abs(dy) ? a + Math.sign(dx) : a + M * Math.sign(dy)); } }}>
      <Coin key={v + '-' + i} size={38} className="pop" colors={[GEMS[v][0], GEMS[v][1]]} label={GEMS[v][2]} />
    </button>)}</div>
    {s.status !== 'play' && <div className="card text-center in"><h2>{s.status === 'won' ? '🏆 Уровень пройден!' : 'Ходы уровня закончились'}</h2>
      <button className="btn w-full mt-3" onClick={() => call('new', { level: s.status === 'won' ? s.level + 1 : s.level })}>{s.status === 'won' ? 'Следующий уровень' : 'Ещё раз'}</button></div>}
  </>;
}

/* ---------- SNAKE и BLOCKS: симуляция в клиенте, сервер повторяет партию по журналу ---------- */
const BCOL = ['', '#22d3ee', '#fbbf24', '#a855f7', '#3b82f6', '#fb923c', '#34d399', '#f43f5e'];
function draw(cv: HTMLCanvasElement, s: any, snake: boolean) {
  const W = snake ? SW : BW, H = snake ? SH : BH, u = 24, g = cv.getContext('2d')!;
  cv.width = W * u; cv.height = H * u;
  const box = (x: number, y: number, col: string, r = 6, glow = 0) => { g.fillStyle = col; g.shadowColor = col; g.shadowBlur = glow; g.beginPath(); (g as any).roundRect ? (g as any).roundRect(x * u + 1, y * u + 1, u - 2, u - 2, r) : g.rect(x * u + 1, y * u + 1, u - 2, u - 2); g.fill(); g.shadowBlur = 0; };
  for (let i = 0; i < W * H; i++) box(i % W, Math.floor(i / W), '#ffffff08', 4);
  if (snake) {
    const t = s as Snake;
    t.body.forEach((c, i) => box(c % SW, Math.floor(c / SW), i ? `hsl(${270 + (i % 8) * 3} 85% ${62 - Math.min(i, 20)}%)` : '#f0d9ff', 9, i ? 0 : 14));
    const coin = (c: number, col: string, ch: string) => { box(c % SW, Math.floor(c / SW), col, 12, 14); g.fillStyle = '#2a1600'; g.font = 'bold 14px sans-serif'; g.textAlign = 'center'; g.fillText(ch, (c % SW) * u + 12, Math.floor(c / SW) * u + 17); };
    coin(t.food, '#fb923c', 'B'); if (t.gold >= 0) coin(t.gold, '#ffe08a', '★');
  } else {
    const t = s as Blocks;
    t.b.forEach((v, i) => v && box(i % BW, Math.floor(i / BW), BCOL[v]));
    t.p.forEach((row, r) => row.forEach((v, c) => v && box(t.x + c, t.y + r, BCOL[t.k + 1], 6, 10)));
  }
}
function Arcade({ id }: { id: string }) {
  const snake = id === 'snake';
  const { toast, patch, me } = useApp();
  const cv = useRef<HTMLCanvasElement>(null), run = useRef<any>(null);
  const [ui, setUi] = useState({ playing: false, score: 0, lines: 0, next: 0 }), [best, setBest] = useState(0), [last, setLast] = useState<number | null>(null), [busy, setBusy] = useState(false);
  const finish = async () => {
    const r = run.current; if (!r) return; run.current = null; cancelAnimationFrame(r.raf);
    setUi((u) => ({ ...u, playing: false }));
    try { const out = await api(`game/${id}/finish`, { id: r.id, inputs: r.log, ticks: r.s.ticks }); setBest(out.best); setLast(out.score); patch(out); haptic('success'); }
    catch (e: any) { toast(e.message); }
  };
  const start = async () => {
    setBusy(true);
    try {
      const out = await api(`game/${id}/start`); patch(out); setLast(null);
      const s: any = snake ? newSnake(out.seed) : newBlocks(out.seed);
      const r: any = { id: out.id, s, log: [], turns: [], hard: out.hard, acc: 0, prev: performance.now(), n: [0, 0], raf: 0 };
      run.current = r; setUi({ playing: true, score: 0, lines: 0, next: s.next });
      const loop = (t: number) => {
        r.acc += Math.min(250, t - r.prev); r.prev = t;
        let step = snake ? snakeMs(s, r.hard) : BLOCK_MS;
        while (r.acc >= step && !s.over) {
          r.acc -= step;
          if (snake) { const turn = r.turns.shift(); if (turn !== undefined) r.log.push([s.ticks, turn]); stepSnake(s, turn); step = snakeMs(s, r.hard); }
          else tickBlocks(s, r.hard);
        }
        draw(cv.current!, s, snake); setUi({ playing: true, score: s.score, lines: s.lines ?? s.eaten, next: s.next ?? 0 });
        if (s.over) { haptic('error'); finish(); } else r.raf = requestAnimationFrame(loop);
      };
      r.raf = requestAnimationFrame(loop);
    } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  };
  useEffect(() => {
    api(`game/${id}/state`).then((r) => { setBest(r.best); patch(r); }).catch((e) => toast(e.message));
    draw(cv.current!, snake ? newSnake(1) : newBlocks(1), snake);
    return () => { finish(); };
  }, []);
  const act = (a: number) => {
    const r = run.current; if (!r) return;
    if (r.n[0] !== r.s.ticks) r.n = [r.s.ticks, 0];
    if (++r.n[1] > 6) return;
    r.log.push([r.s.ticks, a]); actBlocks(r.s, a); draw(cv.current!, r.s, false);
  };
  const swipe = useSwipe((d) => { if (snake) { const r = run.current; if (r && r.turns.length < 2) r.turns.push(d); } else act([2, 1, 4, 0][d]); });
  return <>
    <div className="flex gap-2"><Stat l="Очки" v={fmt(ui.score)} /><Stat l={snake ? 'Монеты' : 'Линии'} v={ui.lines} /><Stat l="Рекорд" v={fmt(best)} /></div>
    <div className="relative mx-auto" style={{ width: snake ? '100%' : 'min(68vw,260px)' }}>
      <canvas ref={cv} {...swipe} className="board w-full block !p-1" />
      {!ui.playing && <div className="absolute inset-0 grid place-items-center bg-black/55 rounded-3xl"><div className="text-center">
        {last !== null && <div className="mb-3"><div className="muted">Результат</div><div className="text-3xl font-black gold">{fmt(last)}</div></div>}
        <button className="btn" disabled={busy} onClick={start}>▶ Играть · {me.games[id].cost} ⚡</button></div></div>}
    </div>
    {!snake && <div className="grid grid-cols-5 gap-2">{['←', '↻', '↓', '⤓', '→'].map((l, i) => <button key={l} className="btn btn-ghost !text-xl !px-0" onPointerDown={() => act([0, 2, 3, 4, 1][i])}>{l}</button>)}</div>}
  </>;
}
