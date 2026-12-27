// Локальный предпросмотр: tsx scripts/local.ts  (нужна сборка public/)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { localD1 } from './d1';
import { handle } from '../server/index';
const root = new URL('../public/', import.meta.url);
const types: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css' };
const env: any = { DB: localD1(process.env.DB_FILE ?? ':memory:'), BOT_TOKEN: process.env.BOT_TOKEN ?? '123:TEST', OWNER_ID: '1', WEBHOOK_SECRET: 'dev', BOT_USERNAME: 'planb_bot', APP_URL: 'http://localhost:8787' };
createServer(async (req, res) => {
  const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
  const url = 'http://localhost' + req.url;
  if (req.url!.startsWith('/api/')) {
    const r = await handle(new Request(url, { method: req.method, headers: req.headers as any, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined }), env);
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text()); return;
  }
  const name = req.url === '/' || req.url!.startsWith('/?') ? 'index.html' : req.url!.slice(1);
  if (!['index.html', 'app.js', 'app.css'].includes(name)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': types[name.split('.').pop()!] }); res.end(await readFile(new URL(name, root)));
}).listen(8787, '127.0.0.1', () => console.log('http://localhost:8787'));
