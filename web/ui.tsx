import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export const WA: any = (window as any).Telegram?.WebApp;
export async function api<T = any>(path: string, body: object = {}): Promise<T> {
  let r: Response;
  try { r = await fetch('/api/' + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-init-data': WA?.initData ?? '' }, body: JSON.stringify(body) }); }
  catch { throw new Error('Нет соединения'); }
  const j: any = await r.json().catch(() => ({ error: 'Сервер недоступен' }));
  if (!r.ok) throw new Error(j.error || 'Ошибка');
  return j;
}
export const haptic = (k: 'light' | 'medium' | 'success' | 'error' = 'light') => {
  const h = WA?.HapticFeedback;
  if (k === 'success' || k === 'error') h?.notificationOccurred(k); else h?.impactOccurred(k);
};
export type App = { me: any; refresh: () => Promise<void>; patch: (r: any) => void; go: (s: string) => void; toast: (m: string) => void };
export const Ctx = createContext<App>(null as any);
export const useApp = () => useContext(Ctx);

export function useLoad<T = any>(path: string, body: object = {}) {
  const { toast } = useApp();
  const [data, set] = useState<T | null>(null);
  const reload = () => api<T>(path, body).then(set).catch((e) => toast(e.message));
  useEffect(() => { set(null); reload(); }, [path, JSON.stringify(body)]);
  return [data, reload, set] as const;
}
export const fmt = (n: number) => (n ?? 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
export const when = (t: number) => new Date(t).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
export const left = (t: number, now: number) => {
  const s = Math.max(0, Math.ceil((t - now) / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((x) => String(x).padStart(2, '0')).join(':');
};
export function useNow(ms = 1000) {
  const [t, set] = useState(Date.now());
  useEffect(() => { const i = setInterval(() => set(Date.now()), ms); return () => clearInterval(i); }, []);
  return t;
}

const COINS: Record<string, [string, string, string]> = {
  bonk: ['#ffc94d', '#d9600f', '🐶'], planb: ['#c18aff', '#5b16c9', 'B'], gold: ['#ffe6a8', '#b97d14', '★'],
};
export function Coin({ kind = 'planb', size = 44, label, colors, className = '' }: { kind?: string; size?: number; label?: ReactNode; colors?: [string, string]; className?: string }) {
  const [c1, c2, mark] = colors ? [...colors, ''] : COINS[kind];
  return <span className={'coin ' + className} style={{ '--s': size + 'px', '--c1': c1, '--c2': c2, '--glow': c1 + '66' } as any}>{label ?? mark}</span>;
}
const PATHS: Record<string, string> = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', games: 'M7 8h10a5 5 0 015 5v1a4 4 0 01-7 2H9a4 4 0 01-7-2v-1a5 5 0 015-5zM7 11v4M5 13h4M16 12h.01M18 14h.01',
  tasks: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2', wallet: 'M3 7a2 2 0 012-2h13v3M3 7v11a2 2 0 002 2h15V8H5a2 2 0 01-2-1zM16 14h.01',
};
export const Icon = ({ n }: { n: string }) => <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[n]} /></svg>;
export const Page = ({ title, back, children, right }: { title?: string; back?: string; children: ReactNode; right?: ReactNode }) => {
  const { go } = useApp();
  return <div className="in flex flex-col gap-3 px-4 pt-4 pb-28 max-w-md mx-auto">
    {title && <div className="flex items-center gap-3">{back && <button className="btn btn-ghost btn-sm" onClick={() => go(back)} aria-label="Назад">←</button>}<h1 className="flex-1">{title}</h1>{right}</div>}
    {children}
  </div>;
};
export const Loading = () => <div className="grid place-items-center py-16"><Coin size={64} className="float" /></div>;
export const Row = ({ title, sub, value, icon, onClick }: { title: ReactNode; sub?: ReactNode; value?: ReactNode; icon?: ReactNode; onClick?: () => void }) =>
  <div className="flex items-center gap-3 py-2" onClick={onClick}>
    {icon !== undefined && <span className="w-10 h-10 rounded-2xl grid place-items-center bg-white/5 text-xl flex-none">{icon}</span>}
    <div className="flex-1 min-w-0"><div className="font-semibold truncate">{title}</div>{sub && <div className="muted">{sub}</div>}</div>
    {value !== undefined && <div className="font-bold text-right">{value}</div>}
  </div>;
export const Tabs = ({ items, value, onChange }: { items: [string, string][]; value: string; onChange: (v: string) => void }) =>
  <div className="scrollx">{items.map(([k, l]) => <button key={k} className={'btn btn-sm ' + (k === value ? '' : 'btn-ghost')} onClick={() => onChange(k)}>{l}</button>)}</div>;
