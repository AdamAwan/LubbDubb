const MINUTE_MS = 60_000;
export function ago(now: number, mins: number): string {
  return new Date(now - mins * MINUTE_MS).toISOString();
}
