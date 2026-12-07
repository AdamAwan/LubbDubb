import type { StoreContext } from './context.js';

// → docs/spec/11-needs-you.md#the-listen-loop-across-a-restart

export type ListenHolder = 'listener' | 'autoSend';

export class ListenStore {
  constructor(private readonly ctx: StoreContext) {}

  read(holder: ListenHolder): unknown {
    const row = this.ctx.prep(`SELECT value FROM listen_memory WHERE holder=?`).get(holder) as
      { value: string } | undefined;
    if (row === undefined) return null;
    try {
      return JSON.parse(row.value) as unknown;
    } catch {
      return null;
    }
  }

  write(holder: ListenHolder, value: unknown): void {
    this.ctx
      .prep(
        `INSERT INTO listen_memory (holder, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(holder) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
      )
      .run(holder, JSON.stringify(value), this.ctx.now());
  }
}
