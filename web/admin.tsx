import { useState } from 'react';
import { api, useApp, useLoad, fmt, when, Page, Row, Tabs, Loading } from './ui';

const L: Record<string, string> = {
  energy: 'Энергия', daily: 'Дневной лимит / Daily', mode: 'Режим (daily | rate)', perMinute: 'Ходов в минуту', regen: 'Восстановление включено',
  games: 'Игры', on: 'Включено', cost: 'Стоимость действия (ходы)', hard: 'Сложность (1 = обычная)', rewards: 'Награды [BONK, PLANB]', win2048Usd: 'Награда за 2048, $',
  budget: 'Бюджет BONK', dailyBonk: 'Всего в день', userDailyBonk: 'На игрока в день', base: 'База PLANB', perStreak: 'Бонус за день серии', maxBonus: 'Макс. бонус серии', week: 'Бонус 7-го дня',
  referral: 'Рефералы', inviter: 'Пригласившему [BONK, PLANB]', friend: 'Другу [BONK, PLANB]', level2: '2-й уровень [BONK, PLANB]', activeAfter: 'Действий до активности', milestones: 'Вехи', n: 'Друзей',
  wallet: 'Вывод', enabled: 'Выводы открыты', network: 'Сеть (ton | solana)', minUsd: 'Минимум, $', feeBonk: 'Комиссия BONK', bonkUsd: 'Курс BONK, $', priceAt: 'Курс обновлён', autoPrice: 'Автокурс',
  plans: 'Тарифы', name: 'Название', stars: 'Цена, Stars', days: 'Дней', mult: 'Множитель PLANB', perks: 'Преимущества', packs: 'Пакеты ходов', moves: 'Ходов', riskLimit: 'Порог подозрительности', bonk: 'BONK', planb: 'PLANB',
};
const GROUPS: [string, string, string[]][] = [['eco', 'Экономика', ['rewards', 'win2048Usd', 'budget', 'daily', 'referral', 'riskLimit']], ['games', 'Игры и энергия', ['games', 'energy']], ['subs', 'Тарифы', ['plans', 'packs']], ['wd', 'Вывод', ['wallet']]];

function Field({ k, v, set }: { k: string; v: any; set: (v: any) => void }) {
  const label = L[k] ?? k;
  if (k === 'priceAt') return <div className="muted">{label}: {v ? when(v) : 'никогда'}</div>;
  if (typeof v === 'boolean') return <label className="flex justify-between items-center gap-2"><span>{label}</span><input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} /></label>;
  if (Array.isArray(v)) return <div><div className="muted mb-1">{label}</div>{typeof v[0] === 'string'
    ? <textarea rows={v.length + 1} value={v.join('\n')} onChange={(e) => set(e.target.value.split('\n'))} />
    : <div className="flex flex-col gap-2">{v.map((x, i) => typeof x === 'object' ? <Field key={i} k={`#${i + 1}`} v={x} set={(y) => set(v.map((o, j) => (j === i ? y : o)))} />
      : <input key={i} inputMode="decimal" value={x} onChange={(e) => set(v.map((o, j) => (j === i ? Number(e.target.value) || 0 : o)))} />)}</div>}</div>;
  if (typeof v === 'object') return <fieldset className="border border-violet-400/20 rounded-2xl p-3 flex flex-col gap-2"><legend className="px-2 font-bold">{label}</legend>{Object.entries(v).map(([kk, vv]) => <Field key={kk} k={kk} v={vv} set={(y) => set({ ...v, [kk]: y })} />)}</fieldset>;
  return <label className="block"><span className="muted">{label}</span><input value={v} inputMode={typeof v === 'number' ? 'decimal' : 'text'} onChange={(e) => set(typeof v === 'number' ? (e.target.value.endsWith('.') || /\.\d*0$/.test(e.target.value) ? e.target.value : Number(e.target.value)) : e.target.value)} /></label>;
}
/** строки, оставшиеся от ввода дробных чисел, превращаются обратно в числа */
const fix = (v: any, ref: any): any => typeof ref === 'number' ? Number(v) : Array.isArray(v) ? v.map((x, i) => fix(x, ref[i] ?? ref[0])) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x, ref?.[k])])) : v;

function Settings({ keys }: { keys: string[] }) {
  const { toast, refresh } = useApp(); const [d, , set] = useLoad('admin/config'); const [orig, setOrig] = useState<any>(null);
  if (!d) return <Loading />;
  if (!orig) { setOrig(d.config); return <Loading />; }
  const save = async () => {
    const patch: any = {};
    for (const k of keys) patch[k] = fix(d.config[k], orig[k]);
    if (patch.wallet) { delete patch.wallet.priceAt; if (patch.wallet.bonkUsd === orig.wallet.bonkUsd) delete patch.wallet.bonkUsd; }
    try { const r = await api('admin/saveConfig', { patch }); set(r); setOrig(r.config); toast('Сохранено'); refresh(); } catch (e: any) { toast(e.message); }
  };
  return <div className="card flex flex-col gap-3">
    {keys.includes('wallet') && <p className="muted m-0">⚠️ Правила Telegram разрешают в Mini App только блокчейн TON. Переключение на Solana может привести к ограничению бота.</p>}
    {keys.map((k) => <Field key={k} k={k} v={d.config[k]} set={(y) => set({ config: { ...d.config, [k]: y } })} />)}
    <button className="btn" onClick={save}>Сохранить</button></div>;
}

const Bars = ({ title, data }: { title: string; data: { d: string; v: number }[] }) => {
  const max = Math.max(1, ...data.map((x) => x.v));
  return <div className="card"><b>{title}</b>{data.length ? <div className="flex items-end gap-1 h-24 mt-2">{data.map((x) => <div key={x.d} title={`${x.d}: ${x.v}`} className="flex-1 bg-violet-500 rounded-t" style={{ height: (x.v / max) * 100 + '%' }} />)}</div> : <p className="muted">Нет данных</p>}
    {data.length > 0 && <div className="flex justify-between muted"><span>{data[0].d.slice(5)}</span><span>макс. {fmt(max)}</span><span>{data.at(-1)!.d.slice(5)}</span></div>}</div>;
};
function Dashboard() {
  const [days, setDays] = useState('14'); const [d] = useLoad('admin/dashboard', { days });
  if (!d) return <Loading />;
  const s = d.stats;
  return <><Tabs value={days} onChange={setDays} items={[['7', '7 дней'], ['14', '14 дней'], ['30', '30 дней'], ['90', '90 дней']]} />
    <div className="grid grid-cols-2 gap-2">{([['Пользователей', s.users], ['Новых за 24ч', s.new24], ['Активных за 24ч', s.active24], ['Онлайн', s.online], ['Игровых сессий', s.sessions], ['Побед', s.wins], ['BONK начислено', s.bonkIssued], ['PLANB начислено', s.planbIssued], ['BONK на балансах', s.bonkHeld], ['PLANB на балансах', s.planbHeld], ['Рефералов', s.referrals], ['Доход, Stars', s.stars], ['Подписок', s.subs], ['Заявок на вывод', s.withdrawals]] as [string, number][]).map(([l, v]) => <div key={l} className="card !p-3"><div className="muted">{l}</div><b className="text-xl">{fmt(v)}</b></div>)}</div>
    <Bars title="Регистрации" data={d.signups} /><Bars title="Доход, Stars" data={d.revenue} /><Bars title="Начислено BONK" data={d.bonk} />
    <div className="card"><b>Игры</b>{d.games.map((g: any) => <Row key={g.game} title={g.game} sub={`игроков ${g.players} · рекорд ${fmt(g.best)}`} value={g.sessions} />)}</div></>;
}

/* универсальная форма действия */
function Form({ fields, label, onSubmit }: { fields: [string, string, string?][]; label: string; onSubmit: (v: any) => Promise<void> }) {
  const init = Object.fromEntries(fields.map(([k, , d]) => [k, d ?? '']));
  const [v, set] = useState<any>(init);
  return <div className="flex flex-col gap-2">{fields.map(([k, p]) => <input key={k} placeholder={p} value={v[k]} onChange={(e) => set({ ...v, [k]: e.target.value })} />)}<button className="btn" onClick={() => onSubmit(v).then(() => set(init), () => {})}>{label}</button></div>;
}
function useAct(reload?: () => void) {
  const { toast } = useApp();
  return async (action: string, body: object, confirmText?: string) => {
    if (confirmText && !confirm(confirmText)) throw new Error('cancel');
    try { const r = await api('admin/' + action, body); toast('Готово'); reload?.(); return r; } catch (e: any) { toast(e.message); throw e; }
  };
}
const quiet = (p: Promise<any>) => { p.catch(() => {}); };

function Users() {
  const { toast } = useApp(); const [id, setId] = useState(''), [d, setD] = useState<any>(null);
  const find = () => api('admin/user', { id }).then(setD).catch((e) => toast(e.message));
  const act = useAct(find);
  const u = d?.user;
  return <><div className="card flex gap-2"><input placeholder="Telegram ID" inputMode="numeric" value={id} onChange={(e) => setId(e.target.value)} /><button className="btn" onClick={find}>Найти</button></div>
    {u && <><div className="card"><b>{u.first_name} {u.username && '@' + u.username}</b><div className="muted">ID {u.id} · игр {u.games} · риск {u.risk} {u.banned ? '· ЗАБЛОКИРОВАН' : ''}</div><div>BONK {fmt(d.balances.BONK)} · PLANB {fmt(d.balances.PLANB)} · ⚡ {d.energy.value}+{d.balances.MOVES} · {u.plan}</div>
      <div className="flex gap-2 mt-2"><button className="btn btn-sm" onClick={() => quiet(act('ban', { id: u.id, banned: !u.banned }, 'Изменить блокировку?'))}>{u.banned ? 'Разблокировать' : 'Заблокировать'}</button><button className="btn btn-ghost btn-sm" onClick={() => quiet(act('clearRisk', { id: u.id }))}>Сбросить риск</button></div></div>
      <div className="card"><b>Изменить баланс</b><p className="muted">Валюта: BONK, PLANB или MOVES (ходы). Минус — списание.</p><Form label="Применить" fields={[['cur', 'BONK | PLANB | MOVES', 'MOVES'], ['amount', 'Сумма'], ['reason', 'Причина']]} onSubmit={(v) => act('adjust', { ...v, id: u.id, amount: Number(v.amount), key: crypto.randomUUID() }, `${v.amount} ${v.cur} для ${u.id}?`)} /></div>
      <div className="card"><b>Операции</b>{d.ledger.map((x: any, i: number) => <Row key={i} title={x.reason} sub={when(x.at)} value={`${fmt(x.amount)} ${x.cur}`} />)}</div>
      <div className="card"><b>Результаты</b>{d.scores.map((x: any, i: number) => <Row key={i} title={x.game} sub={when(x.at)} value={fmt(x.score)} />)}</div>
      <div className="card"><b>Рефералы ({d.referrals.length})</b>{d.referrals.map((x: any) => <Row key={x.id} title={x.first_name} sub={x.id} value={x.ref_qualified ? '✅' : '⏳'} />)}</div>
      <div className="card"><b>Подозрительное</b>{d.suspicious.map((x: any, i: number) => <Row key={i} title={x.kind} sub={x.data} />)}</div></>}</>;
}
function AdminTasks() {
  const [d, reload] = useLoad('admin/tasks'); const act = useAct(reload); const [edit, setEdit] = useState<any>(null);
  const f: [string, string, string?][] = [['title', 'Название'], ['description', 'Описание'], ['icon', 'Иконка (эмодзи)', '⭐'], ['type', 'channel | invite | achievement | streak | games | event', 'channel'], ['target', '@канал, число или код достижения'], ['cur', 'BONK | PLANB | MOVES', 'PLANB'], ['reward', 'Награда'], ['plan', 'пусто | pro | vip'], ['daily', '1 — ежедневное'], ['days', 'Срок в днях, пусто — бессрочно']];
  const body = (v: any) => ({ ...v, reward: Number(v.reward), days: Number(v.days), daily: v.daily === '1' });
  return <><div className="card"><b>{edit ? 'Редактирование #' + edit.id : 'Новое задание'}</b>
    <Form key={edit?.id ?? 0} label="Сохранить" fields={edit ? f.map(([k, p]) => [k, p, String(k === 'daily' ? (edit.daily ? 1 : '') : k === 'days' ? (edit.ends ? Math.ceil((edit.ends - Date.now()) / 864e5) : '') : edit[k] ?? '')]) : f} onSubmit={(v) => act('taskSave', { ...body(v), id: edit?.id, active: edit ? !!edit.active : true }).then(() => setEdit(null))} /></div>
    {d?.rows.map((t: any) => <div className="card" key={t.id}><Row icon={t.icon} title={t.title} sub={`${t.type} · ${t.target} · ${t.reward} ${t.cur} · выполнили ${t.completions}${t.active ? '' : ' · выключено'}`} />
      <div className="flex gap-2"><button className="btn btn-sm" onClick={() => setEdit(t)}>Изменить</button><button className="btn btn-ghost btn-sm" onClick={() => quiet(act('taskSave', { ...t, active: !t.active, days: t.ends ? Math.max(1, Math.ceil((t.ends - Date.now()) / 864e5)) : 0 }))}>{t.active ? 'Выключить' : 'Включить'}</button><button className="btn btn-ghost btn-sm" onClick={() => quiet(act('taskDelete', { id: t.id }, 'Удалить задание?'))}>Удалить</button></div></div>)}</>;
}
function Withdrawals() {
  const [d, reload] = useLoad('admin/withdrawals'); const act = useAct(reload);
  if (!d) return <Loading />;
  return <>{!d.rows.length && <div className="card muted">Заявок нет</div>}{d.rows.map((w: any) => <div className="card" key={w.id}>
    <Row title={`#${w.id} · ${w.name} (${w.user_id})`} sub={`${when(w.at)} · риск ${w.risk}`} value={w.status} />
    <div>{fmt(w.amount)} BONK − комиссия {fmt(w.fee)} = <b className="gold">{fmt(w.amount - w.fee)}</b> (${fmt(w.usd)}) · {w.network}</div><div className="muted break-all select-text">{w.address}{w.tx && <><br />tx: {w.tx}</>}</div>
    <div className="flex gap-2 mt-2">{w.status === 'pending' && <button className="btn btn-sm" onClick={() => quiet(act('withdrawSet', { id: w.id, status: 'approved' }, 'Подтвердить заявку?'))}>Подтвердить</button>}
      {w.status === 'approved' && <button className="btn btn-sm btn-gold" onClick={() => { const tx = prompt('Хеш транзакции (только после реальной отправки)'); if (tx) quiet(act('withdrawSet', { id: w.id, status: 'paid', tx })); }}>Отметить выплаченной</button>}
      {['pending', 'approved'].includes(w.status) && <button className="btn btn-ghost btn-sm" onClick={() => { const note = prompt('Причина отказа'); if (note) quiet(act('withdrawSet', { id: w.id, status: 'rejected', note })); }}>Отклонить</button>}</div></div>)}</>;
}
function Content() {
  const [ev, r1] = useLoad('admin/events'); const [tk, r2] = useLoad('admin/tickets'); const a1 = useAct(r1), a2 = useAct(r2), act = useAct();
  return <><div className="card"><b>Новость</b><Form label="Опубликовать" fields={[['title', 'Заголовок'], ['body', 'Текст']]} onSubmit={(v) => act('news', v)} /></div>
    <div className="card"><b>Новый турнир</b><Form label="Запустить" fields={[['title', 'Название'], ['game', 'merge | tap | match | snake | blocks', 'snake'], ['hours', 'Длительность, часов', '72'], ['cur', 'PLANB | BONK | MOVES', 'PLANB'], ['prizes', 'Призы по местам через запятую', '500,300,100']]} onSubmit={(v) => a1('eventCreate', { ...v, hours: Number(v.hours) })} />
      {ev?.rows.map((e: any) => <Row key={e.id} title={e.title} sub={`${e.game} · до ${when(e.ends)}`} value={e.done ? 'закрыт' : e.ends < Date.now() ? <button className="btn btn-sm" onClick={() => quiet(a1('eventFinish', { id: e.id }))}>Выдать призы</button> : 'идёт'} />)}</div>
    <div className="card"><b>Поддержка</b>{tk?.rows.map((t: any) => <div key={t.id}><Row title={t.text} sub={`${t.user_id} · ${t.reply ? 'Ответ: ' + t.reply : 'без ответа'}`} />{!t.reply && <Form label="Ответить" fields={[['reply', 'Ответ']]} onSubmit={(v) => a2('ticketReply', { id: t.id, ...v })} />}</div>)}</div></>;
}
function Journal() {
  const [d] = useLoad('admin/logs'); const [p, reload] = useLoad('admin/payments'); const [a, r2] = useLoad('admin/admins'); const act = useAct(reload), act2 = useAct(r2);
  return <><div className="card"><b>Платежи</b>{p?.rows.map((o: any) => <Row key={o.id} title={`${o.user_id} · ${o.item} · ⭐${o.stars}`} sub={when(o.paid_at)} value={o.status === 'paid' ? <button className="btn btn-ghost btn-sm" onClick={() => quiet(act('refund', { id: o.id }, 'Вернуть Stars пользователю?'))}>Возврат</button> : o.status} />)}</div>
    <div className="card"><b>Администраторы</b>{a?.rows.map((x: any) => <Row key={x.user_id} title={x.user_id} value={<button className="btn btn-ghost btn-sm" onClick={() => quiet(act2('adminSet', { id: x.user_id, remove: true }, 'Снять права?'))}>Снять</button>} />)}<Form label="Добавить (только владелец)" fields={[['id', 'Telegram ID']]} onSubmit={(v) => act2('adminSet', { id: Number(v.id) }, 'Выдать права администратора?')} /></div>
    <div className="card"><b>Действия администраторов</b>{d?.rows.map((x: any) => <Row key={x.id} title={`${x.action} · ${x.admin_id}`} sub={<span className="break-all">{when(x.at)} · {x.data.slice(0, 160)}</span>} />)}</div>
    <div className="card"><b>Подозрительная активность</b>{d?.suspicious.map((x: any) => <Row key={x.id} title={`${x.kind} · ${x.user_id}`} sub={when(x.at)} />)}</div></>;
}

export function Admin() {
  const [tab, setTab] = useState('dash');
  const group = GROUPS.find((g) => g[0] === tab);
  return <Page title="Админ" back="home">
    <Tabs value={tab} onChange={setTab} items={[['dash', 'Дашборд'], ['users', 'Игроки'], ...GROUPS.map((g) => [g[0], g[1]] as [string, string]), ['tasks', 'Задания'], ['payouts', 'Заявки'], ['content', 'Контент'], ['log', 'Журнал']]} />
    {tab === 'dash' && <Dashboard />}{tab === 'users' && <Users />}{group && <Settings key={tab} keys={group[2]} />}
    {tab === 'tasks' && <AdminTasks />}{tab === 'payouts' && <Withdrawals />}{tab === 'content' && <Content />}{tab === 'log' && <Journal />}
  </Page>;
}
