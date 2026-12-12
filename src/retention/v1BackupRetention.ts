import { failure } from '../primitives.js';
import type { ErrorRecorder } from '../errorLog.js';
import { pruneV1Backups, V1_BACKUP_KEEP_DAYS, V1_DB_PATH } from '../store/v1Database.js';
import { DailySweep } from './dailySweep.js';

// → docs/spec/configuration.md#carried-over-on-first-boot

interface V1BackupRetentionDeps {
  errors: ErrorRecorder;
  v1Path?: string;
  now?: () => number;
}

export class V1BackupRetentionDesk {
  private readonly window: DailySweep;

  constructor(private readonly deps: V1BackupRetentionDeps) {
    this.window = new DailySweep(V1_BACKUP_KEEP_DAYS, deps.now);
  }

  run(): void {
    if (!this.window.due()) return;
    try {
      for (const path of pruneV1Backups(this.deps.v1Path ?? V1_DB_PATH, Date.parse(this.window.cutoff())))
        console.log(`[lubbdubb] deleted v1's database backup ${path}`);
    } catch (err) {
      this.deps.errors.record({
        source: 'cycle',
        message: `Deleting v1's database backup failed: ${failure(err)}`,
      });
    }
  }
}
