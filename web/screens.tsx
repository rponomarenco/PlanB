import { useState } from 'react';
import { api, useApp, useLoad, useNow, left, fmt, when, haptic, WA, Coin, Page, Row, Tabs, Loading } from './ui';
import { GAMES, Energy } from './games';

const Balance = ({ kind, v, label }: { kind: string; v: number; label: string }) =>
  <div className="card flex-1 flex items-center gap-3 !p-3"><Coin kind={kind} size={38} /><div><div className="muted">{label}</div><div className="font-extrabold text-lg">{fmt(v)}</div></div></div>;

export function Home() {
  const { me, go } = useApp(); const now = useNow();
  const [w] = useLoad('wallet');
  return <Page>
    <div className="flex items-center justify-between">
      <span className="logo text-2xl">PLANB</span>
      <button className="btn btn-ghost btn-sm flex items-center gap-2" onClick={() => go('profile')}>{me.user.photo ? <img src={me.user.photo} className="w-6 h-6 rounded-full" /> : '👤'} {me.user.name || 'Профиль'}</button>
    </div>
    <div className="hero">
      <div className="opacity-80 text-sm">Баланс BONK ≈ в долларах</div>
      <div className="text-4xl font-black mt-1">{w ? '$' + fmt(w.usd) : '—'}</div>
      <div className="mt-4 flex gap-2 relative z-10"><button className="btn btn-gold flex-1" onClick={() => go('games')}>🎮 Играть</button><button className="btn btn-ghost flex-1" onClick={() => go('wallet')}>Кошелёк</button></div>
    </div>
    <div className="flex gap-3"><Balance kind="bonk" v={me.balances.BONK} label="BONK" /><Balance kind="planb" v={me.balances.PLANB} label="PLANB" /></div>
    <Energy />
    <div className="card flex items-center gap-3" onClick={() => go('daily')}>
      <Coin size={52} className="float" /><div className="flex-1"><b>PLANB Daily</b><div className="muted">{me.daily.nextAt > now ? 'Следующая через ' + left(me.daily.nextAt, now) : `Доступно +${me.daily.amount} PLANB`}</div></div>
      <span className="gold font-bold">🔥 {me.daily.streak}</span>
    </div>
    {me.events.map((e: any) => <div key={e.title + e.ends} className="card" onClick={() => go('game:' + e.game)}><Row icon="🏟" title={e.title} sub={`${GAMES.find((g) => g.id === e.game)?.name} · ещё ${left(e.ends, now)}`} value={<span className="gold">{fmt(JSON.parse(e.prizes).reduce((a: number, b: number) => a + b, 0))} {e.cur}</span>} /></div>)}
    <div className="card !py-2">
      <Row icon="✅" title="Задания" sub="Выполняйте и получайте награды" value="›" onClick={() => go('tasks')} />
      <Row icon="🤝" title="Друзья" sub={`Приглашено: ${me.friends}`} value="›" onClick={() => go('friends')} />
      <Row icon="🏆" title="Рейтинг" sub="Общий, недельный, по играм" value="›" onClick={() => go('leaderboard')} />
      <Row icon="👑" title={`Подписка ${me.plan.toUpperCase()}`} sub={me.plan === 'free' ? 'Больше энергии с PRO и VIP' : 'до ' + when(me.planUntil)} value="›" onClick={() => go('shop')} />
    </div>
    <h2>Новости</h2>
    {me.news.length ? me.news.map((n: any) => <div className="card" key={n.at}><b>{n.title}</b><p className="muted mb-0 whitespace-pre-line">{n.body}</p></div>) : <div className="card muted">Пока новостей нет.</div>}
    {me.admin && <button className="btn btn-ghost" onClick={() => go('admin')}>🛠 Админ-панель</button>}
  </Page>;
}

export function Daily() {
  const { me, refresh, toast } = useApp(); const now = useNow(); const [busy, setBusy] = useState(false), [got, setGot] = useState(0);
  const [p, reload] = useLoad('profile');
  const ready = me.daily.nextAt <= now;
  const claim = async () => {
    if (!ready || busy) return; setBusy(true);
    try { const r = await api('daily'); setGot(r.amount); haptic('success'); await refresh(); reload(); } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  };
  const day = me.daily.streak % 7;
  return <Page title="PLANB Daily">
    <div className="text-center"><div className="muted">Баланс PLANB</div><div className="text-4xl font-black">{fmt(me.balances.PLANB)}</div></div>
    <div className="grid place-items-center py-5 relative">
      <button onClick={claim} className={'bg-transparent border-0 p-0 halo active:scale-95 transition-transform ' + (ready ? '' : 'opacity-60')} aria-label="Получить"><Coin size={210} className="float" /></button>
      {got > 0 && <span key={got + me.daily.streak} className="fly !absolute text-4xl top-10">+{got}</span>}
    </div>
    <button className="btn btn-gold w-full !text-lg" disabled={!ready || busy} onClick={claim}>{ready ? `DAILY CLAIM · +${me.daily.amount}` : left(me.daily.nextAt, now)}</button>
    <div className="card"><div className="flex justify-between"><b>🔥 Серия: {me.daily.streak} дн.</b><span className="muted">7-й день — бонус</span></div>
      <div className="grid grid-cols-7 gap-1 mt-3">{[1, 2, 3, 4, 5, 6, 7].map((i) => <div key={i} className={'rounded-xl py-2 text-center text-xs font-bold ' + (i <= (day || (me.daily.streak ? 7 : 0)) ? 'bg-violet-500' : 'bg-white/5')}>{i === 7 ? '🎁' : i}</div>)}</div>
      <p className="muted mb-0">Пропустите больше суток после открытия награды — серия начнётся заново. PLANB — внутренние баллы приложения, не криптовалюта.</p></div>
    <div className="card"><b>История</b>{p?.ledger.filter((x: any) => x.cur === 'PLANB').slice(0, 15).map((x: any, i: number) => <Row key={i} title={x.reason} sub={when(x.at)} value={(x.amount > 0 ? '+' : '') + fmt(x.amount)} />)}</div>
  </Page>;
}

export function Friends() {
  const { toast } = useApp(); const [d] = useLoad('friends');
  if (!d) return <Page title="Друзья" back="home"><Loading /></Page>;
  const share = `https://t.me/share/url?url=${encodeURIComponent(d.link)}&text=${encodeURIComponent('Заходи в PLANB — игры и задания прямо в Telegram')}`;
  const r = d.rules;
  return <Page title="Друзья" back="home">
    <div className="hero"><div className="text-lg font-bold">Приглашайте друзей</div><p className="opacity-90 text-sm">Вам {fmt(r.inviter[0])} BONK и {r.inviter[1]} PLANB, другу {fmt(r.friend[0])} BONK и {r.friend[1]} PLANB — когда он сделает {r.activeAfter} действий в играх. Выплаты зависят от дневного бюджета.</p>
      <div className="flex gap-2 relative z-10"><button className="btn btn-gold flex-1" onClick={() => WA?.openTelegramLink ? WA.openTelegramLink(share) : window.open(share)}>Пригласить</button>
        <button className="btn btn-ghost" onClick={() => navigator.clipboard.writeText(d.link).then(() => toast('Ссылка скопирована'), () => toast(d.link))}>Копировать</button></div></div>
    <div className="card text-xs break-all select-text">{d.link}</div>
    <div className="flex gap-2"><div className="card flex-1 text-center"><div className="muted">Приглашено</div><b className="text-2xl">{d.invited}</b></div><div className="card flex-1 text-center"><div className="muted">Активных</div><b className="text-2xl">{d.active}</b></div></div>
    <div className="card"><b>Получено</b>{d.earned.length ? d.earned.map((e: any) => <Row key={e.cur} title={e.cur} value={fmt(e.s)} />) : <p className="muted">Пока нет начислений</p>}
      {r.milestones.map((m: any) => <Row key={m.n} icon={d.active >= m.n ? '✅' : '🎯'} title={`${m.n} активных друзей`} value={<span className="gold">{fmt(m.bonk)} BONK</span>} />)}</div>
    <div className="card"><b>История</b>{d.list.map((f: any, i: number) => <Row key={i} title={f.name || 'Игрок'} sub={when(f.created)} value={f.active ? '✅' : '⏳'} />)}{!d.list.length && <p className="muted">Ещё никого нет</p>}</div>
  </Page>;
}

export function Tasks() {
  const { toast, refresh } = useApp(); const [d, reload] = useLoad('tasks'); const [busy, setBusy] = useState(0);
  const run = async (t: any) => {
    setBusy(t.id);
    try { const r = await api('tasks/complete', { id: t.id }); haptic('success'); toast(`+${fmt(r.reward)} ${r.cur === 'MOVES' ? 'ходов' : r.cur}`); await reload(); await refresh(); }
    catch (e: any) { toast(e.message); } finally { setBusy(0); }
  };
  return <Page title="Задания">
    {!d ? <Loading /> : !d.rows.length ? <div className="card muted">Новые задания скоро появятся.</div> : d.rows.map((t: any) => <div key={t.id} className={'card ' + (t.done ? 'opacity-60' : '')}>
      <Row icon={t.icon} title={t.title} sub={t.description} />
      <div className="muted">{t.daily ? 'Ежедневное · ' : ''}{t.plan ? t.plan.toUpperCase() + ' · ' : ''}{t.ends ? 'до ' + when(t.ends) : ''}</div>
      <div className="flex items-center gap-2 mt-1"><span className="gold font-bold flex-1">+{fmt(t.reward)} {t.cur === 'MOVES' ? '⚡' : t.cur}</span>
        {t.type === 'channel' && !t.done && <button className="btn btn-ghost btn-sm" onClick={() => WA?.openTelegramLink(`https://t.me/${String(t.target).replace('@', '')}`)}>Открыть</button>}
        <button className="btn btn-sm" disabled={t.done || t.locked || busy === t.id} onClick={() => run(t)}>{t.done ? '✓ Готово' : t.locked ? '🔒' : 'Проверить'}</button></div>
    </div>)}
  </Page>;
}

export function Shop() {
  const { me, refresh, toast, go } = useApp(); const [d, reload] = useLoad('shop');
  const buy = async (kind: string, item: string) => {
    try {
      const { link } = await api('shop/buy', { kind, item });
      WA.openInvoice(link, (status: string) => { if (status === 'paid') { toast('Оплата принята, начисляем…'); setTimeout(() => { refresh(); reload(); }, 2500); } });
    } catch (e: any) { toast(e.message); }
  };
  if (!d) return <Page title="Магазин" back="home"><Loading /></Page>;
  return <Page title="Магазин" back="home">
    {Object.entries<any>(d.plans).filter(([, p]) => p.on).map(([k, p]) => <div key={k} className={k === 'vip' ? 'hero' : 'card'}>
      <div className="flex justify-between items-center"><h1>{p.name}</h1>{me.plan === k && <span className="gold font-bold">Ваш тариф</span>}</div>
      <ul className="pl-4 text-sm leading-6">{p.perks.map((x: string) => <li key={x}>{x}</li>)}</ul>
      {k !== 'free' && <button className="btn btn-gold w-full relative z-10" onClick={() => buy('plan', k)}>⭐ {p.stars} · {p.days} дней</button>}
    </div>)}
    <h2>Дополнительные ходы</h2>
    <div className="grid grid-cols-3 gap-2">{Object.entries<any>(d.packs).filter(([, p]) => p.on).map(([k, p]) => <button key={k} className="card text-white text-center" onClick={() => buy('pack', k)}><div className="text-2xl">⚡</div><b>{fmt(p.moves)}</b><div className="gold text-sm">⭐ {p.stars}</div></button>)}</div>
    <p className="muted">Оплата только через Telegram Stars. Подписка не продлевается автоматически и заканчивается в срок. <span className="underline" onClick={() => go('profile')}>Поддержка</span></p>
    <div className="card"><b>Мои платежи</b>{d.payments.map((x: any, i: number) => <Row key={i} title={`${x.kind === 'plan' ? 'Подписка' : 'Ходы'} ${x.item.toUpperCase()}`} sub={when(x.at) + (x.status === 'refunded' ? ' · возврат' : '')} value={'⭐ ' + x.stars} />)}{!d.payments.length && <p className="muted">Покупок пока нет</p>}</div>
  </Page>;
}

const STATUS: Record<string, string> = { pending: '⏳ Pending', approved: '✔️ Approved', rejected: '✖️ Rejected', paid: '✅ Paid' };
export function Wallet() {
  const { toast, refresh } = useApp(); const [d, reload] = useLoad('wallet');
  const [amount, setAmount] = useState(''), [address, setAddress] = useState(''), [busy, setBusy] = useState(false);
  if (!d) return <Page title="Кошелёк BONK"><Loading /></Page>;
  const n = Math.floor(Number(amount) || 0);
  const send = async () => {
    if (!confirm(`Вывести ${fmt(n)} BONK?\nАдрес: ${address}\nКомиссия: ${fmt(d.fee)} BONK`)) return;
    setBusy(true);
    try { await api('wallet/withdraw', { amount: n, address }); toast('Заявка создана'); setAmount(''); reload(); refresh(); } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  };
  return <Page title="Кошелёк BONK">
    <div className="hero text-center"><div className="grid place-items-center"><Coin kind="bonk" size={72} className="float" /></div><div className="text-4xl font-black mt-3">{fmt(d.balance)}</div><div className="opacity-80">≈ ${fmt(d.usd)}</div></div>
    <div className="card flex flex-col gap-3">
      <div className="flex justify-between muted"><span>Доступно: {fmt(d.balance)}</span><span>Минимум: ${d.minUsd}{d.minBonk ? ` (${fmt(d.minBonk)})` : ''}</span></div>
      {!d.enabled ? <div className="text-center py-2"><b>Выводы пока не открыты</b><p className="muted mb-0">Баланс сохраняется. Мы сообщим в новостях.</p></div> : <>
        <input inputMode="numeric" placeholder="Сумма BONK" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <input placeholder={d.network === 'ton' ? 'Адрес TON-кошелька' : 'Адрес Solana-кошелька'} value={address} onChange={(e) => setAddress(e.target.value)} />
        {n > 0 && <div className="muted">≈ ${fmt(n * d.price)} · комиссия {fmt(d.fee)} · к получению {fmt(Math.max(0, n - d.fee))} BONK</div>}
        <button className="btn" disabled={busy || n < d.minBonk || n > d.balance || !address} onClick={send}>Создать заявку</button>
        <p className="muted m-0">Заявки проверяются вручную. Проверьте адрес и сеть: ошибочный перевод вернуть нельзя.</p></>}
    </div>
    <div className="card"><b>Выводы</b>{d.withdrawals.map((w: any) => <Row key={w.id} title={`${fmt(w.amount)} BONK`} sub={<>{when(w.at)} · {w.address.slice(0, 6)}…{w.address.slice(-4)}{w.tx && <span className="block break-all">tx: {w.tx}</span>}{w.note && <span className="block">{w.note}</span>}</>} value={STATUS[w.status]} />)}{!d.withdrawals.length && <p className="muted">Пока нет заявок</p>}</div>
    <div className="card"><b>Начисления и расходы</b>{d.history.map((x: any, i: number) => <Row key={i} title={x.reason} sub={when(x.at)} value={<span className={x.amount > 0 ? 'text-emerald-300' : 'text-rose-300'}>{x.amount > 0 ? '+' : ''}{fmt(x.amount)}</span>} />)}{!d.history.length && <p className="muted">Пока пусто</p>}</div>
  </Page>;
}

export function Leaderboard() {
  const [game, setGame] = useState('all'), [span, setSpan] = useState('week');
  const [d] = useLoad('leaderboard', { game, span });
  return <Page title="Рейтинг" back="home">
    <Tabs value={span} onChange={setSpan} items={[['week', 'Неделя'], ['month', 'Месяц'], ['all', 'Всё время']]} />
    <Tabs value={game} onChange={setGame} items={[['all', 'Очки'], ['achievements', 'Достижения'], ...GAMES.map((g) => [g.id, g.icon + ' ' + g.name.replace(/BONK |CRYPTO /, '')] as [string, string])]} />
    <div className="card">{!d ? <Loading /> : !d.rows.length ? <p className="muted">Станьте первым!</p> : d.rows.map((r: any) => <div key={r.place} className={r.me ? 'bg-violet-500/25 rounded-xl px-2' : ''}><Row icon={['🥇', '🥈', '🥉'][r.place - 1] ?? r.place} title={r.name || 'Игрок'} value={fmt(r.score)} /></div>)}</div>
  </Page>;
}

export function Profile() {
  const { me, go, toast } = useApp(); const [d, reload] = useLoad('profile'); const [text, setText] = useState('');
  const u = me.user;
  const send = async () => { try { await api('support', { text }); setText(''); toast('Отправлено. Ответ придёт в чат бота'); reload(); } catch (e: any) { toast(e.message); } };
  return <Page title="Профиль" back="home">
    <div className="card flex items-center gap-4">{u.photo ? <img src={u.photo} className="w-16 h-16 rounded-full ring-2 ring-violet-500" /> : <Coin size={60} label={(u.name || '?')[0]} />}
      <div><b className="text-lg">{u.name}</b><div className="muted">{u.username && '@' + u.username}</div><div className="muted select-text">ID {u.id} · с {new Date(u.created).toLocaleDateString('ru-RU')}</div></div></div>
    <div className="grid grid-cols-3 gap-2">{[['Уровень', u.level], ['Игр', u.games], ['Побед', u.wins], ['BONK', me.balances.BONK], ['PLANB', me.balances.PLANB], ['Друзей', me.friends]].map(([l, v]) => <div key={l as string} className="card !p-3 text-center"><div className="muted">{l}</div><b>{fmt(v as number)}</b></div>)}</div>
    <div className="card !py-2"><Row icon="👑" title={'Подписка ' + me.plan.toUpperCase()} value="›" onClick={() => go('shop')} /><Row icon="🤝" title="Друзья" value="›" onClick={() => go('friends')} /><Row icon="🏆" title="Рейтинг" value="›" onClick={() => go('leaderboard')} />{me.admin && <Row icon="🛠" title="Админ-панель" value="›" onClick={() => go('admin')} />}</div>
    {d && <>
      <div className="card"><b>Рекорды</b>{d.records.map((r: any) => <Row key={r.game} title={GAMES.find((g) => g.id === r.game)?.name} value={fmt(r.score)} />)}</div>
      <div className="card"><b>Достижения</b>{d.achievements.filter((a: any) => !a.code.startsWith('daily')).map((a: any) => <Row key={a.code} icon="🏅" title={a.code.startsWith('match_level:') ? 'CRYPTO MATCH: уровень ' + a.code.split(':')[1] : a.code.replace('_', ': ').toUpperCase()} sub={a.paid ? 'Награда получена' : 'Ожидает выплаты'} />)}</div>
      <div className="card"><b>Операции</b>{d.ledger.slice(0, 20).map((x: any, i: number) => <Row key={i} title={x.reason} sub={when(x.at)} value={`${x.amount > 0 ? '+' : ''}${fmt(x.amount)} ${x.cur === 'MOVES' ? '⚡' : x.cur}`} />)}</div>
      <div className="card flex flex-col gap-2"><b>Поддержка</b><textarea rows={3} placeholder="Опишите вопрос" value={text} onChange={(e) => setText(e.target.value)} /><button className="btn" disabled={text.trim().length < 5} onClick={send}>Отправить</button>
        {d.tickets.map((t: any, i: number) => <Row key={i} title={t.text} sub={t.reply ? 'Ответ: ' + t.reply : 'Ждёт ответа'} />)}</div>
    </>}
    <p className="muted text-center">PLANB и BONK в приложении — игровые баллы. Заработок, выплаты и листинг не гарантируются.</p>
  </Page>;
}
