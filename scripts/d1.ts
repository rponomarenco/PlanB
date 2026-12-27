// Локальная замена Cloudflare D1 поверх node:sqlite (для тестов и предпросмотра).
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import type { DB, Stmt } from '../server/core';
export function localD1(file = ':memory:'): DB {
  const db = new DatabaseSync(file);
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const make = (sql: string, args: any[] = []): any => ({
    bind: (...v: any[]) => make(sql, v),
    exec: () => ({ results: db.prepare(sql).all(...args) }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
  });
  return {
    prepare: (sql) => make(sql) as Stmt,
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = stmts.map((s: any) => s.exec()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
