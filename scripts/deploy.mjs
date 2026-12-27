// Запуск: node scripts/deploy.mjs  — публикует PLANB в Cloudflare и подключает бота. Можно запускать повторно.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
process.chdir(fileURLToPath(new URL('..', import.meta.url)));

const run = (args, { input, capture = true, soft = false } = {}) => {
  const r = spawnSync('npx', ['--yes', 'wrangler@4', ...args], { input, encoding: 'utf8', shell: process.platform === 'win32', stdio: capture ? ['pipe', 'pipe', 'pipe'] : 'inherit' });
  const out = (r.stdout || '') + (r.stderr || '');
  if (r.status !== 0 && !soft) { console.error(out); console.error('\n❌ Ошибка на шаге: wrangler ' + args.join(' ')); process.exit(1); }
  return out;
};
const saved = existsSync('.deploy.json') ? JSON.parse(readFileSync('.deploy.json', 'utf8')) : {};
const rl = createInterface({ input: process.stdin, output: process.stdout });
const token = process.env.BOT_TOKEN || (await rl.question('Токен бота от @BotFather: ')).trim();
const owner = saved.owner || (await rl.question('Ваш Telegram ID (узнать: @userinfobot): ')).trim();
rl.close();
if (!/^\d+$/.test(owner)) { console.error('ID должен состоять из цифр'); process.exit(1); }
const tg = async (method, body = {}) => {
  const j = await (await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  if (!j.ok) { console.error('❌ Telegram: ' + j.description); process.exit(1); }
  return j.result;
};
const bot = await tg('getMe');

console.log('1/5 Вход в Cloudflare (откроется браузер)…');
if (/not authenticated/i.test(run(['whoami'], { soft: true }))) run(['login'], { capture: false });

console.log('2/5 База данных…');
let toml = readFileSync('wrangler.toml', 'utf8');
if (!/database_id = "[0-9a-f-]{36}"/.test(toml)) {
  run(['d1', 'create', 'planb'], { soft: true });
  const list = run(['d1', 'list', '--json']);
  const db = JSON.parse(list.slice(list.indexOf('['), list.lastIndexOf(']') + 1)).find((d) => d.name === 'planb');
  if (!db) { console.error('❌ Не удалось создать базу:\n' + list); process.exit(1); }
  toml = toml.replace(/database_id = ".*"/, `database_id = "${db.uuid}"`);
}
toml = toml.replace(/BOT_USERNAME = ".*"/, `BOT_USERNAME = "${bot.username}"`);
writeFileSync('wrangler.toml', toml);
run(['d1', 'execute', 'planb', '--remote', '--yes', '--file', 'schema.sql']);

console.log('3/5 Публикация…');
let out = run(['deploy'], { capture: true });
const url = out.match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0] || saved.url;
if (!url) { console.error(out + '\n❌ Не найден адрес приложения. Запустите "npx wrangler deploy" вручную и повторите.'); process.exit(1); }
writeFileSync('wrangler.toml', toml.replace(/APP_URL = ".*"/, `APP_URL = "${url}"`));
run(['deploy']);

console.log('4/5 Секреты…');
const hook = saved.hook || randomBytes(24).toString('hex');
for (const [k, v] of [['BOT_TOKEN', token], ['OWNER_ID', owner], ['WEBHOOK_SECRET', hook]]) run(['secret', 'put', k], { input: v });
writeFileSync('.deploy.json', JSON.stringify({ owner, url, hook }));

console.log('5/5 Подключение бота…');
await tg('setWebhook', { url: url + '/bot/webhook', secret_token: hook, allowed_updates: ['message', 'pre_checkout_query'] });
await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: 'PLANB', web_app: { url } } });
await tg('setMyCommands', { commands: [{ command: 'start', description: 'Открыть PLANB' }, { command: 'terms', description: 'Условия' }, { command: 'paysupport', description: 'Помощь с оплатой' }] });
console.log(`\n✅ Готово!\nПриложение: ${url}\nБот: https://t.me/${bot.username}\n\nОсталось в @BotFather: /mybots → ваш бот → Bot Settings → Configure Mini App → Enable,\nи вставить адрес ${url} (нужно для реферальных ссылок).`);
