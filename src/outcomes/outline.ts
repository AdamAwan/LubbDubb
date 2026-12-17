import { isContainerType } from '../issueRelations.js';
import type { MirroredTicket } from '../store/tickets.js';
import type { ResearchNode } from '../types.js';
import type { OutcomeModule, OutcomeModules, OutcomeNode, OutcomeRow, OutcomesPage, OutcomeTicket } from '../wire.js';

// → docs/spec/outcomes.md#the-tree

type Drawn = Pick<OutcomesPage, 'nodes' | 'trees' | 'loose' | 'gaps'>;
type Gap = Drawn['gaps'][number];

interface Tracker {
  items: readonly MirroredTicket[];
  /** The tracker's container types (Feature, Epic), as `issueContainerTypes` names them. */
  containerTypes: readonly string[];
  /** Where the harness last placed a ticket; absent where modules are off. */
  placed?: (ticket: number) => OutcomeModule;
}

/** Each node's parent in the drawing, its children under it, and what the tracker nests. */
interface Shape {
  byId: ReadonlyMap<string, ResearchNode>;
  primary: ReadonlyMap<string, string | null>;
  children: ReadonlyMap<string, readonly ResearchNode[]>;
  /** Every node under each, through any of its parents: what tests a solution and what reaches work. */
  under: ReadonlyMap<string, readonly ResearchNode[]>;
}

/** Draws the nodes as one tree per outcome and the loose ones apart, joins their tickets to the tracker mirror, and names the gaps. */
export function drawOutcomes(nodes: readonly ResearchNode[], tracker: Tracker): Drawn {
  const shape = shapeOf(nodes);
  const drawn = new Set<string>();
  const { placed } = tracker;
  const trees = nodes
    .filter((n) => n.kind === 'outcome')
    .map((o) => {
      const rows = drawFrom(o, shape, drawn);
      return { outcome: o.id, rows, modules: placed === undefined ? null : modulesOf(rows, shape.byId, placed) };
    });
  const loose: OutcomeRow[] = [];
  for (const n of nodes)
    if (shape.primary.get(n.id) === null && !drawn.has(n.id)) loose.push(...drawFrom(n, shape, drawn));
  for (const n of nodes) if (!drawn.has(n.id)) loose.push(...drawFrom(n, shape, drawn));
  const covers = coveredBy(tracker.items);
  return {
    nodes: joinTickets(nodes, tracker.items, covers, placed),
    trees,
    loose,
    gaps: [...nodeGaps(nodes, shape.under), ...featureGaps(nodes, tracker, covers)],
  };
}

/** Every ticket an opportunity reaches: linked at or under it, and every tracker item under those. → docs/spec/outcomes.md#in-insights */
export function tracedTickets(nodes: readonly ResearchNode[], items: readonly MirroredTicket[]): Set<number> {
  const { byId, under } = shapeOf(nodes);
  const opportunities = nodes.filter((n) => n.kind === 'opportunity').map((n) => n.id);
  const reachedNodes = reach(opportunities, (id) => (under.get(id) ?? []).map((n) => n.id));
  const linked = [...reachedNodes].flatMap((id) => byId.get(id)?.tickets.map((t) => t.number) ?? []);
  const covers = coveredBy(items);
  return reach(linked, (t) => covers.get(t) ?? []);
}

function reach<K>(starts: Iterable<K>, next: (k: K) => Iterable<K>): Set<K> {
  const seen = new Set<K>();
  const visit = (k: K): void => {
    if (seen.has(k)) return;
    seen.add(k);
    for (const n of next(k)) visit(n);
  };
  for (const k of starts) visit(k);
  return seen;
}

function shapeOf(nodes: readonly ResearchNode[]): Shape {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const primary = new Map<string, string | null>();
  for (const n of nodes) {
    const first = n.parents.find((p) => byId.has(p.id) && p.id !== n.id)?.id ?? null;
    primary.set(n.id, n.kind === 'outcome' ? null : first);
  }
  const children = new Map<string, ResearchNode[]>();
  const under = new Map<string, ResearchNode[]>();
  for (const n of nodes) {
    const parent = primary.get(n.id);
    if (parent != null) append(children, parent, n);
    for (const p of new Set(n.parents.map((x) => x.id)))
      if (n.kind !== 'outcome' && byId.has(p) && p !== n.id) append(under, p, n);
  }
  return { byId, primary, children, under };
}

function append<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else list.push(value);
}

/** The rows of `root` and every node drawn under it that `drawn` does not hold yet. */
function drawFrom(root: ResearchNode, shape: Shape, drawn: Set<string>): OutcomeRow[] {
  const rows: OutcomeRow[] = [];
  const visit = (n: ResearchNode, depth: number): void => {
    if (drawn.has(n.id)) return;
    drawn.add(n.id);
    rows.push(nodeRow(n, depth, shape));
    const kids = shape.children.get(n.id) ?? [];
    for (const kid of kids) visit(kid, depth + 1);
    const empty = emptyLayer(n, shape.under.get(n.id) ?? []);
    if (empty !== null) rows.push({ depth: depth + 1, id: null, empty, fit: null, alsoUnder: [] });
  };
  visit(root, 0);
  return rows;
}

function nodeRow(n: ResearchNode, depth: number, shape: Shape): OutcomeRow {
  const under = shape.primary.get(n.id) ?? null;
  return {
    depth,
    id: n.id,
    empty: null,
    fit: n.parents.find((p) => p.id === under)?.fit ?? null,
    alsoUnder: n.parents
      .filter((p) => p.id !== under && shape.byId.has(p.id))
      .map((p) => ({ id: p.id, title: shape.byId.get(p.id)!.title, fit: p.fit })),
  };
}

function emptyLayer(n: ResearchNode, kids: readonly ResearchNode[]): string | null {
  if (n.kind === 'solution' && !kids.some((k) => k.kind === 'assumption' || k.kind === 'experiment'))
    return 'No assumptions or experiments written yet. Not tested.';
  if (n.kind === 'assumption' && !kids.some((k) => k.kind === 'experiment')) return 'No experiment yet. Not tested.';
  return null;
}

/** Each tracker item's children in the tracker, by number: a link to a Feature covers its stories. */
function coveredBy(items: readonly MirroredTicket[]): Map<number, number[]> {
  const covers = new Map<number, number[]>();
  for (const t of items) if (t.parent != null) append(covers, t.parent.number, t.number);
  return covers;
}

function joinTickets(
  nodes: readonly ResearchNode[],
  items: readonly MirroredTicket[],
  covers: ReadonlyMap<number, readonly number[]>,
  placed: Tracker['placed'],
): OutcomeNode[] {
  const mirror = new Map(items.map((t) => [t.number, t]));
  const join = (t: ResearchNode['tickets'][number]): OutcomeTicket => {
    const item = mirror.get(t.number);
    return {
      ...t,
      title: item?.title ?? null,
      state: item?.workItemState ?? item?.state ?? null,
      url: item?.url ?? null,
      covers: covers.get(t.number)?.length ?? 0,
      module: placed === undefined ? null : placed(t.number),
    };
  };
  return nodes.map((n) => ({ ...n, tickets: n.tickets.map(join) }));
}

/** The modules the tickets drawn in a tree fall in, each ticket counted once. */
function modulesOf(
  rows: readonly OutcomeRow[],
  byId: Shape['byId'],
  placed: (ticket: number) => OutcomeModule,
): OutcomeModules {
  const tickets = new Set(
    rows.flatMap((r) => (r.id === null ? [] : (byId.get(r.id)?.tickets ?? []))).map((t) => t.number),
  );
  const names = new Set<string>();
  let inNoModule = 0;
  let notKnown = 0;
  for (const m of [...tickets].map(placed)) {
    if (!m.known) notKnown += 1;
    else if (m.name === null) inNoModule += 1;
    else names.add(m.name);
  }
  return { names: [...names].sort(), inNoModule, notKnown };
}

function nodeGaps(nodes: readonly ResearchNode[], children: Shape['under']): Gap[] {
  const out: Gap[] = [];
  for (const n of nodes) {
    if (n.kind === 'outcome' && n.metric?.script == null) out.push(noReading(n));
    if (n.kind === 'solution' && !reachesTicket(n, children))
      out.push({ kind: 'no-work', node: n.id, ticket: null, text: `“${n.title}” links no ticket, here or below it.` });
  }
  return out;
}

function noReading(n: ResearchNode): Gap {
  const text =
    n.metric === null
      ? `“${n.title}” names no metric, so nothing can say whether it moved.`
      : `“${n.title}” has a metric in words only: no script reads it.`;
  return { kind: 'no-reading', node: n.id, ticket: null, text };
}

/** Open container items (Features, Epics) that no node links, directly or through a story under them. */
function featureGaps(
  nodes: readonly ResearchNode[],
  tracker: Tracker,
  covers: ReadonlyMap<number, readonly number[]>,
): Gap[] {
  const reached = reachedItems(
    nodes.flatMap((n) => n.tickets.map((t) => t.number)),
    tracker.items,
    covers,
  );
  const isOpenContainer = (item: MirroredTicket): boolean =>
    item.state === 'open' && isContainerType(item.issueType, tracker.containerTypes);
  return tracker.items
    .filter((item) => isOpenContainer(item) && !reached.has(item.number))
    .map((item) => ({
      kind: 'no-why',
      node: null,
      ticket: item.number,
      text: `${item.issueType ?? 'Item'} #${String(item.number)} “${item.title}” is reached by no node.`,
    }));
}

/** The linked items, every item above them in the tracker, and every item below them. */
function reachedItems(
  linked: readonly number[],
  items: readonly MirroredTicket[],
  covers: ReadonlyMap<number, readonly number[]>,
): Set<number> {
  const parentOf = new Map(items.flatMap((t) => (t.parent == null ? [] : [[t.number, t.parent.number] as const])));
  const reached = new Set<number>();
  const down = (n: number): void => {
    if (reached.has(n)) return;
    reached.add(n);
    for (const c of covers.get(n) ?? []) down(c);
  };
  for (const n of linked) {
    down(n);
    for (let up = parentOf.get(n); up !== undefined && !reached.has(up); up = parentOf.get(up)) reached.add(up);
  }
  return reached;
}

function reachesTicket(n: ResearchNode, children: Shape['children'], seen = new Set<string>()): boolean {
  if (n.tickets.length > 0) return true;
  if (seen.has(n.id)) return false;
  seen.add(n.id);
  return (children.get(n.id) ?? []).some((k) => reachesTicket(k, children, seen));
}
