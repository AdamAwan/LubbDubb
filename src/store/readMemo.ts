import type Database from 'better-sqlite3';

// → docs/spec/13-store-reads.md

const MAX_ENTRIES = 2000;
const NOT_DETERMINISTIC = /'now'|current_(?:time|date)|random\s*\(/i;
const MODES = ['pluck', 'raw', 'expand', 'iterate', 'bind'] as const;

/** Every table a write might touch: an unreadable plan clears the whole memo. */
const EVERY_TABLE = null;

/** The tables a statement reads or writes; null when its plan opens one this memo cannot place. */
type Tables = string[] | null;

/**
 * Answers a repeated read from memory until a write touches one of the tables it read. One per
 * connection. A memoised statement forgets the tables its plan writes; any other write on the
 * connection — `db.prepare`, `db.exec` — and any other connection's commit forget everything.
 */
export class ReadMemo {
  private readonly entries = new Map<string, unknown>();
  private readonly byTable = new Map<string, Set<string>>();
  private readonly shapes = new Map<string, Tables>();
  private roots: Map<number, string> | null = null;
  private version: unknown = null;
  private readonly dataVersion: Database.Statement;

  private readonly raw: Database.Database['prepare'];

  constructor(private readonly db: Database.Database) {
    this.raw = db.prepare.bind(db);
    this.dataVersion = this.raw('PRAGMA data_version').pluck();
    const exec = db.exec.bind(db);
    Object.defineProperty(db, 'prepare', {
      configurable: true,
      value: (...args: Parameters<Database.Database['prepare']>) => this.guard(this.raw(...args)),
    });
    Object.defineProperty(db, 'exec', {
      configurable: true,
      value: (sql: string): Database.Database => {
        const result = exec(sql);
        this.forget(EVERY_TABLE);
        return result;
      },
    });
  }

  /** Compiles a statement for {@link wrap}, past the guard every other `db.prepare` passes through. */
  compile(sql: string): Database.Statement {
    return this.raw(sql);
  }

  /** A write compiled outside `prep` names no tables this memo has read, so it forgets them all. */
  private guard(statement: Database.Statement): Database.Statement {
    if (statement.readonly) return statement;
    for (const method of ['run', 'get', 'all'] as const) {
      const original = methodOf(statement, method);
      Object.defineProperty(statement, method, {
        configurable: true,
        value: (...args: unknown[]): unknown => {
          const result = original(args);
          this.forget(EVERY_TABLE);
          return result;
        },
      });
    }
    return statement;
  }

  /** Another connection's commit moves `data_version`; nothing it wrote is known table by table, so all goes. */
  private outsideWrites(): void {
    const version = this.dataVersion.get();
    if (version === this.version) return;
    this.version = version;
    this.forget(EVERY_TABLE);
  }

  wrap(statement: Database.Statement, sql: string): void {
    let moded = false;
    for (const mode of MODES) {
      const original = methodOf(statement, mode);
      Object.defineProperty(statement, mode, {
        configurable: true,
        value: (...args: unknown[]): unknown => {
          moded = true;
          return original(args);
        },
      });
    }
    const cacheable = statement.readonly && !NOT_DETERMINISTIC.test(sql);
    for (const method of ['get', 'all'] as const) {
      const original = methodOf(statement, method);
      Object.defineProperty(statement, method, {
        configurable: true,
        value: (...args: unknown[]): unknown => {
          if (!statement.readonly) return this.written(sql, args, () => original(args));
          if (!cacheable) return original(args);
          if (moded) return original(args);
          return this.read(sql, method, args, () => original(args));
        },
      });
    }
    const run = methodOf(statement, 'run');
    Object.defineProperty(statement, 'run', {
      configurable: true,
      value: (...args: unknown[]): Database.RunResult => this.written(sql, args, () => run(args) as Database.RunResult),
    });
  }

  /** A statement either changes nothing or completes, so the memo forgets only once a write has run. */
  private written<T>(sql: string, args: unknown[], go: () => T): T {
    const result = go();
    this.forget(this.shape(sql, args, true));
    return result;
  }

  private read(sql: string, method: 'get' | 'all', args: unknown[], go: () => unknown): unknown {
    const key = keyOf(method, sql, args);
    this.outsideWrites();
    if (key !== null && this.entries.has(key)) {
      const held = this.entries.get(key);
      this.entries.delete(key);
      this.entries.set(key, held);
      return Array.isArray(held) ? [...held] : held;
    }
    const result = go();
    if (key === null || this.db.inTransaction) return result;
    const tables = this.shape(sql, args, false);
    if (tables === null || tables.length === 0) return result;
    const held = freeze(result);
    this.remember(key, held, tables);
    return Array.isArray(held) ? [...held] : held;
  }

  private remember(key: string, value: unknown, tables: string[]): void {
    this.entries.set(key, value);
    for (const table of tables) {
      let keys = this.byTable.get(table);
      if (keys === undefined) this.byTable.set(table, (keys = new Set()));
      keys.add(key);
    }
    if (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
  }

  private forget(tables: string[] | null): void {
    if (tables === EVERY_TABLE) {
      this.entries.clear();
      this.byTable.clear();
      return;
    }
    for (const table of tables) {
      const keys = this.byTable.get(table);
      if (keys === undefined) continue;
      for (const key of keys) this.entries.delete(key);
      this.byTable.delete(table);
    }
  }

  /** The tables a statement's plan opens, read once from `EXPLAIN` with the first call's arguments. */
  private shape(sql: string, args: unknown[], write: boolean): Tables {
    if (this.shapes.has(sql)) return this.shapes.get(sql) ?? EVERY_TABLE;
    const plan = this.raw(`EXPLAIN ${sql}`).all(...args) as { opcode: string; p2: number; p3: number }[];
    const opens = plan.filter((op) => op.opcode === 'OpenRead' || op.opcode === 'OpenWrite');
    const placed = this.place(opens) ?? this.place(opens, true);
    // A whole-table DELETE empties the table with `Clear` and opens nothing to write.
    const blind = write && !opens.some((op) => op.opcode === 'OpenWrite');
    const tables = placed === null || blind ? EVERY_TABLE : [...new Set(placed)];
    this.shapes.set(sql, tables);
    return tables;
  }

  private place(opens: { p2: number; p3: number }[], reload = false): string[] | null {
    if (reload || this.roots === null) {
      const rows = this.raw(`SELECT rootpage, tbl_name FROM sqlite_schema WHERE rootpage > 0`).all() as {
        rootpage: number;
        tbl_name: string;
      }[];
      this.roots = new Map(rows.map((r) => [r.rootpage, r.tbl_name]));
    }
    const tables: string[] = [];
    for (const op of opens) {
      const table = op.p3 === 0 ? this.roots.get(op.p2) : undefined;
      if (table === undefined) return null;
      tables.push(table);
    }
    return tables;
  }
}

/** A statement's method as it stands: its own wrapper if it has one, else the prototype's, looked up per call. */
function methodOf(statement: Database.Statement, name: string): (args: unknown[]) => unknown {
  const own = Object.getOwnPropertyDescriptor(statement, name)?.value as ((...a: unknown[]) => unknown) | undefined;
  if (own !== undefined) return (args) => own.apply(statement, args);
  const proto = Object.getPrototypeOf(statement) as Record<string, (...a: unknown[]) => unknown>;
  return (args) => proto[name]!.apply(statement, args);
}

function keyOf(method: string, sql: string, args: unknown[]): string | null {
  try {
    return `${method}\u0000${sql}\u0000${JSON.stringify(args)}`;
  } catch {
    return null;
  }
}

function freeze(value: unknown): unknown {
  if (Array.isArray(value)) {
    for (const row of value) Object.freeze(row);
    return Object.freeze(value);
  }
  return value !== null && typeof value === 'object' ? Object.freeze(value) : value;
}
