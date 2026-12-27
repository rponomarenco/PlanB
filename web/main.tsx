import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, Ctx, WA, Coin, Icon, Loading, fmt, haptic } from './ui';
import { Home, Daily, Friends, Tasks, Shop, Wallet, Leaderboard, Profile } from './screens';
import { GameList, Game } from './games';
import { Admin } from './admin';

const SCREENS: Record<string, () => any> = { home: Home, games: GameList, daily: Daily, friends: Friends, tasks: Tasks, shop: Shop, wallet: Wallet, leaderboard: Leaderboard, profile: Profile, admin: Admin };

function App() {
  const [me, setMe] = useState<any>(null), [screen, setScreen] = useState('home'), [msg, setMsg] = useState(''), [err, setErr] = useState(''), [rewards, setRewards] = useState<any[]>([]);
  const timer = useRef<any>(0);
  const toast = (m: string) => { setMsg(m); clearTimeout(timer.current); timer.current = setTimeout(() => setMsg(''), 3000); };
  const gain = (r: any[] | undefined) => { const real = r?.filter((x) => x.bonk || x.planb); if (real?.length) { setRewards(real); haptic('success'); } };
  const refresh = async () => { try { const m = await api('me'); setMe(m); setErr(''); gain(m.rewards); } catch (e: any) { setErr(e.message); } };
  const patch = (r: any) => { if (r.wallet) setMe((m: any) => ({ ...m, ...r.wallet })); gain(r.rewards); };
  useEffect(() => { WA?.ready(); WA?.expand(); WA?.setHeaderColor?.('#10091F'); WA?.setBackgroundColor?.('#10091F'); WA?.disableVerticalSwipes?.(); refresh(); }, []);
  const go = (s: string) => { window.scrollTo(0, 0); setScreen(s); if (s === 'home') refresh(); };
  useEffect(() => {
    const b = WA?.BackButton; if (!b) return;
    const back = () => go(screen.startsWith('game:') ? 'games' : 'home');
    if (screen === 'home') b.hide(); else { b.show(); b.onClick(back); }
    return () => b.offClick(back);
  }, [screen]);

  if (!me) return <div className="min-h-screen grid place-items-center text-center p-8"><div><div className="logo text-4xl mb-8">PLANB</div>{err ? <><p>{err}</p><button className="btn" onClick={refresh}>Повторить</button></> : <Loading />}</div></div>;
  const Screen = SCREENS[screen];
  const root = screen.startsWith('game:') ? 'games' : screen;
  return <Ctx.Provider value={{ me, refresh, patch, go, toast }}>
    {Screen ? <Screen key={screen} /> : <Game key={screen} id={screen.slice(5)} />}
    {!screen.startsWith('game:') && <nav className="nav">
      {[['home', 'HOME'], ['games', 'GAMES'], ['daily', 'PLANB'], ['tasks', 'TASKS'], ['wallet', 'WALLET']].map(([k, l]) => <button key={k} className={root === k ? 'on' : ''} onClick={() => go(k)}>
        {k === 'daily' ? <Coin size={40} className="-mt-5" /> : <Icon n={k} />}{l}</button>)}
    </nav>}
    {msg && <div className="toast card in !py-3">{msg}</div>}
    {rewards.length > 0 && <div className="shade" onClick={() => setRewards([])}><div className="in">
      <div className="flex justify-center gap-4"><Coin kind="bonk" size={90} className="float" /><Coin size={90} className="float" /></div>
      <h1 className="mt-6">Награда!</h1>
      <p className="text-2xl font-black gold">{[['BONK', rewards.reduce((a, x) => a + x.bonk, 0)], ['PLANB', rewards.reduce((a, x) => a + x.planb, 0)]].filter(([, v]) => v).map(([c, v]) => `+${fmt(v as number)} ${c}`).join('  ')}</p>
      <button className="btn">Забрать</button></div></div>}
  </Ctx.Provider>;
}
createRoot(document.getElementById('root')!).render(<App />);
