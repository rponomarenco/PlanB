// Проход по всем экранам в настоящем браузере с подписанным тестовым initData.
const { chromium } = require('playwright');
const { createHmac } = require('node:crypto');
const user = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 1, first_name: 'Owner' }) };
const check = Object.entries(user).map(([k, v]) => `${k}=${v}`).sort().join('\n');
const hash = createHmac('sha256', createHmac('sha256', 'WebAppData').update('123:TEST').digest()).update(check).digest('hex');
const initData = new URLSearchParams({ ...user, hash }).toString();
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !m.text().includes('Failed to load resource') && errors.push(m.text()));
  p.on('response', (r) => r.url().includes('/api/') && r.status() >= 400 && errors.push(r.status() + ' ' + r.url()));
  await p.route('https://telegram.org/**', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.Telegram={WebApp:{initData:${JSON.stringify(initData)},ready(){},expand(){}}}` }));
  await p.goto('http://localhost:8787');
  const shot = async (n) => { await p.waitForTimeout(700); await p.screenshot({ path: `shots/${n}.png` }); };
  const back = async () => { for (let i = 0; i < 3 && await p.locator('.shade').count(); i++) { await p.locator('.shade button').click(); await p.waitForTimeout(150); } await p.getByLabel('Назад').click(); };
  const nav = async (l) => { for (let i = 0; i < 3 && await p.locator('.shade').count(); i++) { await p.locator('.shade button').click(); await p.waitForTimeout(150); } await p.locator('.nav button', { hasText: l }).click(); };
  await shot('home');
  await nav('PLANB'); await p.getByText('DAILY CLAIM').click(); await shot('daily');
  await nav('GAMES'); await shot('games');
  for (const [id, name] of [['merge', 'BONK MERGE'], ['tap', 'BONK TAP'], ['match', 'CRYPTO MATCH'], ['snake', 'BONK SNAKE'], ['blocks', 'BONK BLOCKS']]) {
    if (id !== 'merge') await back(); await p.getByText(name, { exact: true }).click(); await p.waitForTimeout(500);
    if (id === 'merge') for (const k of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']) { await p.keyboard.press(k); await p.waitForTimeout(200); }
    if (id === 'tap') { for (let i = 0; i < 12; i++) { await p.getByLabel('Тап').dispatchEvent('pointerdown', { clientX: 190, clientY: 400 }); await p.waitForTimeout(90); } await p.waitForTimeout(4300); }
    if (id === 'snake' || id === 'blocks') {
      await p.getByText('▶ Играть').click(); await p.waitForTimeout(600);
      if (id === 'blocks') for (const l of ['←', '←', '⤓', '→', '→', '⤓', '⤓']) await p.getByRole('button', { name: l, exact: true }).dispatchEvent('pointerdown');
      await shot(id);
      await p.getByText('▶ Играть').waitFor({ timeout: 40000 }).catch(async () => { if (id === 'blocks') { for (let i = 0; i < 40; i++) { const x = p.getByRole('button', { name: '⤓', exact: true }); await x.dispatchEvent('pointerdown'); await p.waitForTimeout(80); } } });
      await p.getByText('Результат').waitFor({ timeout: 40000 });
    } else await shot(id);
  }
  await back();
  await nav('TASKS'); await shot('tasks');
  await nav('WALLET'); await shot('wallet');
  for (const [t, n] of [['Друзья', 'friends'], ['Рейтинг', 'leaderboard'], ['Подписка FREE', 'shop']]) { await nav('HOME'); await p.getByText(t, { exact: true }).click(); await shot(n); }
  await nav('HOME'); await p.getByRole('button', { name: /Owner/ }).click(); await shot('profile');
  await nav('HOME'); await p.getByText('Админ-панель').click(); await shot('admin');
  for (const t of ['Игроки', 'Экономика', 'Игры и энергия', 'Тарифы', 'Вывод', 'Задания', 'Заявки', 'Контент', 'Журнал']) {
    await p.getByRole('button', { name: t, exact: true }).click(); await p.waitForTimeout(350);
    if (t === 'Экономика') { await p.getByRole('button', { name: 'Сохранить' }).click(); await shot('admin_eco'); }
  }
  console.log(errors.length ? errors : 'без ошибок');
  await b.close();
})();
