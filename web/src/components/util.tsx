import type { JSX, ReactNode } from 'react';
import { BareLink, LinkButton, type ButtonLook, type OpenUsage } from './button.js';
import { CONTROL_CLASS } from './controls.js';

// → docs/spec/cockpit.md

type ExtLinkProps = { href: string; title?: string; children: ReactNode } & (
  | { boxed?: boolean; look?: undefined; control?: undefined; usage?: undefined }
  | { look: ButtonLook; control?: undefined; usage: OpenUsage }
  | { control: true; look?: undefined; usage: OpenUsage }
);

/**
 * An external link that opens safely in a new tab.
 *
 * `boxed` is the difference between the two shapes a reference takes: a token
 * standing on its own gets the box (`.ref-out`), a reference inside a sentence
 * gets the arrow alone. It defaults to unboxed because every caller here is prose
 * or a chip that already has a box of its own — only `<Ref>` draws the standalone
 * token, and it says so. Worn as a control (`look` or `control`) it is a press
 * and names its `usage` event.
 *
 * @public shared with `refs.tsx`, which resolves a ref against several keys
 * before it has a URL to hand over — one definition of `target`/`rel`, because a
 * second one is how a link ends up handing the opener away.
 */
export function ExtLink(props: ExtLinkProps): JSX.Element {
  const out = {
    href: props.href,
    title: props.title,
    target: '_blank',
    rel: 'noopener noreferrer',
    children: props.children,
  };
  if (props.usage === undefined) return <a className={props.boxed === true ? 'ext-ref ref-out' : 'ext-ref'} {...out} />;
  if (props.control === true) return <BareLink className={CONTROL_CLASS} {...out} usage={props.usage} />;
  return <LinkButton {...out} {...props.look} usage={props.usage} />;
}

export function refLink(token: string, refUrls: Record<string, string>): ReactNode {
  const url = refUrls[token];
  return url ? <ExtLink href={url}>{token}</ExtLink> : token;
}

export function artifactHref(flag: { id: string; ref: string }, artifactUrls: Record<string, string>): string {
  if (/^https?:\/\//i.test(flag.ref)) return flag.ref;
  return artifactUrls[flag.id] ?? `/artifacts/${encodeURIComponent(flag.id)}`;
}

const REF_TOKEN = /#\d+/g;

export function linkify(text: string, refUrls: Record<string, string>): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(REF_TOKEN)) {
    const at = m.index;
    if (at > last) out.push(text.slice(last, at));
    out.push(<span key={key++}>{refLink(m[0], refUrls)}</span>);
    last = at + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function statusDot(status: string): JSX.Element {
  const cls =
    status === 'passing' || status === 'done'
      ? 'green'
      : status === 'failing' || status === 'failed'
        ? 'red'
        : status === 'waiting'
          ? 'amber'
          : status === 'running' || status === 'starting'
            ? 'blue'
            : 'grey';
  return <span className={`dot ${cls}`} title={status} />;
}

/** How long ago, with no "ago": `42s`, `7m`, `3h`. */
export function age(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  const secs = Math.max(0, Math.round((now - then) / 1000));
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.round(secs / 60)}m`;
  return `${Math.round(secs / 3600)}h`;
}

export function relTime(iso: string, now: number = Date.now()): string {
  return `${age(iso, now)} ago`;
}

export function untilTime(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const secs = Math.round((then - now) / 1000);
  if (secs <= 0) return 'any moment';
  if (secs < 60) return `${secs}s`;
  return `${Math.floor(secs / 60)}m ${secs % 60}s`;
}

export function relAge(iso: string, now: number = Date.now()): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const days = Math.floor((now - then) / 86_400_000);
  if (days < 1) return relTime(iso, now);
  if (days < 14) return `${days}d ago`;
  return new Date(then).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export function absDate(iso: string): string {
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return iso;
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtUsd(n: number): string {
  return n >= 100 ? `$${Math.round(n)}` : `$${n.toFixed(2)}`;
}

export function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return `${n}`;
}

export function agentUsageLine(a: {
  costUsd: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  numTurns: number | null;
}): string | null {
  if (a.costUsd == null && a.inputTokens == null && a.outputTokens == null) return null;
  const parts: string[] = [];
  if (a.costUsd != null) parts.push(fmtUsd(a.costUsd));
  if (a.inputTokens != null || a.outputTokens != null)
    parts.push(`${fmtTokens(a.inputTokens ?? 0)}→${fmtTokens(a.outputTokens ?? 0)} tok`);
  if (a.numTurns != null) parts.push(`${a.numTurns} turns`);
  return parts.join(' · ');
}

export function elapsed(fromIso: string, toIso: string | null, now: number = Date.now()): string {
  const from = new Date(fromIso).getTime();
  const to = toIso ? new Date(toIso).getTime() : now;
  const secs = Math.max(0, Math.round((to - from) / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  if (m < 60) return `${m}:${String(s).padStart(2, '0')}`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

/**
 * How long there is left, worded as a span: `in 7h 12m`, `in 4m`, `any moment`
 * once it is up.
 *
 * `relTime` is for a stamp that has already happened, and clamps a future one to
 * `0s ago` — which is not a rounding error, it is the wrong sentence: a stall
 * park read as already spent. A deadline is a different question from an age,
 * so it gets its own reading.
 */
export function timeLeft(iso: string, now: number = Date.now()): string {
  const secs = Math.round((new Date(iso).getTime() - now) / 1000);
  if (!Number.isFinite(secs)) return '';
  if (secs <= 0) return 'any moment';
  if (secs < 60) return `in ${secs}s`;
  const m = Math.floor(secs / 60);
  return m < 60 ? `in ${m}m` : `in ${Math.floor(m / 60)}h ${m % 60}m`;
}

export function planIssueOf(originRef: string): number | null {
  const m = /^issue:(\d+)$/.exec(originRef);
  return m ? Number(m[1]) : null;
}

export function partOriginOf(issueNumber: number | null, slug: string): string {
  return issueNumber === null ? '' : `issue:${issueNumber}:part:${slug}`;
}

/* How long a pull request or an ask has been waiting, in the one shape every
   surface says it in. → docs/spec/cockpit.md */
export function waitedFor(sinceIso: string, now: number): string {
  const hours = Math.floor(Math.max(0, now - Date.parse(sinceIso)) / 3_600_000);
  if (hours >= 24) return `${Math.floor(hours / 24)}d`;
  return hours >= 1 ? `${hours}h` : age(sinceIso, now);
}

export async function copyRich(text: string, html: string): Promise<void> {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      }),
    ]);
  } catch {
    await copyText(text);
  }
}

export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('aria-hidden', 'true');
    document.body.appendChild(area);
    area.select();
    try {
      if (!document.execCommand('copy')) throw new Error('the browser refused to copy');
    } finally {
      area.remove();
    }
  }
}
