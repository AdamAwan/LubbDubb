import { filesReading, goalAgentsReading, transcriptReading } from './workAgents.js';
import { workSubtreeReading } from './workGraph.js';
import {
  assigneesReading,
  goalDescriptionsReading,
  localRunOutputReading,
  planHistoryReading,
  prDescriptionReading,
  retrospectiveReading,
  scratchpadReading,
  tenantOutputReading,
} from './workReadings.js';
import { fixtureWorld } from './workShared.js';

// → docs/spec/10-development.md#the-hosted-demo

type Route = { pattern: RegExp; answer: (now: number, url: URL, m: readonly string[]) => unknown };

const n = (s: string | undefined): number => Number(s);
const s = (raw: string | undefined): string => decodeURIComponent(raw ?? '');

const ROUTES: Route[] = [
  { pattern: /^\/api\/work\/([^/]+)$/, answer: (now, _url, m) => workSubtreeReading(now, fixtureWorld(), s(m[1])) },
  {
    pattern: /^\/api\/agents\/([^/]+)\/transcript$/,
    answer: (now, url, m) => transcriptReading(now, fixtureWorld(), s(m[1]), url),
  },
  { pattern: /^\/api\/agents\/([^/]+)\/files$/, answer: (now, _url, m) => filesReading(now, s(m[1])) },
  {
    pattern: /^\/api\/issues\/(\d+)\/agents$/,
    answer: (now, url, m) => goalAgentsReading(now, fixtureWorld(), n(m[1]), url),
  },
  {
    pattern: /^\/api\/goals\/(\d+)\/descriptions$/,
    answer: (now, _url, m) => goalDescriptionsReading(now, fixtureWorld(), n(m[1])),
  },
  { pattern: /^\/api\/prs\/assignees$/, answer: (_now, url) => assigneesReading(url) },
  {
    pattern: /^\/api\/prs\/(\d+)\/description$/,
    answer: (now, _url, m) => prDescriptionReading(now, fixtureWorld(), n(m[1])),
  },
  {
    pattern: /^\/api\/retrospectives\/([^/]+)$/,
    answer: (now, _url, m) => retrospectiveReading(now, fixtureWorld(), s(m[1])),
  },
  { pattern: /^\/api\/scratchpads\/([^/]+)$/, answer: (now, _url, m) => scratchpadReading(now, s(m[1])) },
  {
    pattern: /^\/api\/plans\/([^/]+)\/history$/,
    answer: (now, _url, m) => planHistoryReading(now, fixtureWorld(), s(m[1])),
  },
  { pattern: /^\/api\/tenant-commands\/([^/]+)\/output$/, answer: (now, _url, m) => tenantOutputReading(now, s(m[1])) },
  { pattern: /^\/api\/local-run\/output$/, answer: () => localRunOutputReading() },
];

/** The demo's answer to a GET this module owns, or undefined when the path is not one of them. */
export function workReading(now: number, url: URL): unknown {
  for (const route of ROUTES) {
    const m = route.pattern.exec(url.pathname);
    if (m) return route.answer(now, url, m);
  }
  return undefined;
}
