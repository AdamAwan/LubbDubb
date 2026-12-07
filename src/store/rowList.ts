import type Database from 'better-sqlite3';

// → docs/spec/13-store-reads.md#held-lists

/** One row of a held list: its id, its rowid for the tie-break, and what the store hands out. */
export interface HeldRow<T> {
  readonly id: string;
  readonly rowid: number;
  readonly value: T;
}

/** A table row read with its rowid. */
export type WithRowid<R extends { id: string }> = R & { rowid: number };

export function heldRow<R extends { id: string }, T>(r: WithRowid<R>, hydrate: (r: R) => T): HeldRow<T> {
  return { id: r.id, rowid: r.rowid, value: hydrate(r) };
}

/**
 * A whole table's list, hydrated once and kept in the order its SQL gives. A write the owning
 * module makes to one row re-reads that row and moves it to its place; anything else reloads.
 */
export class RowList<T> {
  private rows: HeldRow<T>[] | null = null;
  private version: unknown = null;
  private readonly dataVersion: Database.Statement;

  constructor(
    private readonly db: Database.Database,
    private readonly opts: {
      /** Every row, in the order the list is read. */
      all: () => HeldRow<T>[];
      /** One row by id; undefined once it is gone. */
      one: (id: string) => HeldRow<T> | undefined;
      /** Whether `a` comes strictly before `b`, as `all`'s `ORDER BY` puts them. */
      before: (a: HeldRow<T>, b: HeldRow<T>) => boolean;
    },
  ) {
    this.dataVersion = db.prepare('PRAGMA data_version').pluck();
  }

  list(): T[] {
    const version = this.dataVersion.get();
    if (version !== this.version) {
      this.version = version;
      this.rows = null;
    }
    if (this.rows !== null) return this.rows.map((r) => r.value);
    const rows = this.opts.all().map((r) => ({ ...r, value: deepFreeze(r.value) }));
    if (!this.db.inTransaction) this.rows = rows;
    return rows.map((r) => r.value);
  }

  /** After a write to the row `id`, whether it was added, changed or deleted. */
  changed(id: string): void {
    if (this.rows === null) return;
    if (this.db.inTransaction) {
      this.rows = null;
      return;
    }
    const at = this.rows.findIndex((r) => r.id === id);
    if (at >= 0) this.rows.splice(at, 1);
    const row = this.opts.one(id);
    if (row === undefined) return;
    const held = { ...row, value: deepFreeze(row.value) };
    const to = this.rows.findIndex((r) => this.opts.before(held, r));
    this.rows.splice(to < 0 ? this.rows.length : to, 0, held);
  }
}

function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const inner of Object.values(value)) deepFreeze(inner);
  return Object.freeze(value);
}
