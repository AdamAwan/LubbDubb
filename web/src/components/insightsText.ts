// → docs/spec/25-insights.md

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function agentTime(ms: number): string {
  if (ms < HOUR) return `${Math.max(0, Math.round(ms / MINUTE))}m`;
  if (ms >= 10 * HOUR) return `${Math.round(ms / HOUR)}h`;
  const hours = Math.floor(ms / HOUR);
  const minutes = Math.round((ms - hours * HOUR) / MINUTE);
  if (minutes === 60) return `${hours + 1}h`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${String(minutes).padStart(2, '0')}m`;
}

export function money(usd: number | null): string {
  if (usd === null) return '';
  return usd >= 10 ? `$${Math.round(usd)}` : `$${usd.toFixed(2)}`;
}

export function share(fraction: number): string {
  return `${Math.round(fraction * 100)}%`;
}

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  const suffix = ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${suffix}`;
}

export function dayMonth(iso: string): string {
  const at = new Date(iso);
  return `${at.getDate()} ${MONTHS[at.getMonth()]}`;
}

function clock(at: Date): string {
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
}

export function dayAndTime(iso: string): string {
  const at = new Date(iso);
  return `${DAYS[at.getDay()]} ${clock(at)}`;
}
