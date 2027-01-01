import { useEffect, useState } from 'react';
import { Text } from '@mantine/core';
import { api } from '../api.js';
import type { WorkNodeView } from '../types.js';
import { Ref, RefLinksExtended } from './refs.js';
import { WorkRow } from './workTree.js';
import { FoldToggle } from './collapsible.js';
import { Card, CardHead } from './kit.js';
import { Tag } from './tag.js';

// → docs/spec/cockpit.md

function RecordGoals({
  goals,
  rootUrls,
  showGoals,
  onToggle,
}: {
  goals: WorkNodeView[];
  rootUrls: Record<string, string>;
  showGoals: boolean;
  onToggle: () => void;
}) {
  return (
    <Card>
      {/* Collapsed, not dropped. A goal's record is on its goal page now, but
          `Ref` is the only thing that knows whether this ref *has* one — a
          ticket the snapshot has forgotten has no page, and hiding its root
          here would make its record unreachable rather than relocated. So the
          rows stay, drawn as references, and the component picks the
          destination. */}
      <CardHead
        title={
          <FoldToggle
            subject="record"
            open={showGoals}
            onToggle={onToggle}
            label={`${goals.length} ${goals.length === 1 ? 'goal' : 'goals'}`}
            title="Each of these is drawn in full on its own goal page"
          />
        }
        note="each on its own page"
      />
      {showGoals && (
        <RefLinksExtended refUrls={rootUrls}>
          {goals.map((root) => (
            <div className="pn-row" key={root.ref}>
              <span className="cn-refs rec-ref">
                <Ref to={root.ref} />
              </span>
              <Text span fz="md" fw={600} className="pn-body">
                {root.title}
              </Text>
              <span className="rec-tag">
                <Tag tone={root.terminal ? 'green' : undefined}>{root.status}</Tag>
              </span>
            </div>
          ))}
        </RefLinksExtended>
      )}
    </Card>
  );
}

function RecordRoot({
  root,
  open,
  subtree,
  now,
  onToggle,
}: {
  root: WorkNodeView;
  open: boolean;
  subtree: { nodes: WorkNodeView[]; refUrls: Record<string, string> } | null;
  now: number;
  onToggle: () => void;
}) {
  return (
    <div className="rec-root">
      <div className="pn-row">
        <span className="pn-body">
          <FoldToggle
            subject="record"
            open={open}
            onToggle={onToggle}
            label={
              <Text span fz="md" fw={600}>
                {root.title}
              </Text>
            }
            hint={false}
          />
        </span>
        {/* Plain, not a link: the expanded subtree draws this same root
                    node with its ref linked. */}
        <code className="rec-id">{root.ref}</code>
        <span className="rec-tag">
          <Tag tone={root.terminal ? 'green' : undefined}>{root.status}</Tag>
        </span>
      </div>
      {open &&
        (subtree === null ? (
          <p className="pn-note">Reading the record…</p>
        ) : (
          <div className="rec-tree">
            <RefLinksExtended refUrls={subtree.refUrls}>
              {subtree.nodes.map((node) => (
                <WorkRow key={node.ref} node={node} nodes={subtree.nodes} now={now} />
              ))}
            </RefLinksExtended>
          </div>
        ))}
    </div>
  );
}

export function RecordPanel({ now }: { now: number }) {
  const [roots, setRoots] = useState<WorkNodeView[]>([]);
  const [rootUrls, setRootUrls] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [showGoals, setShowGoals] = useState(false);
  const [subtree, setSubtree] = useState<{ nodes: WorkNodeView[]; refUrls: Record<string, string> } | null>(null);

  useEffect(() => {
    void api.getWorkRoots().then((r) => {
      setRoots(r.roots);
      setRootUrls(r.refUrls);
    });
  }, []);

  useEffect(() => {
    if (open === null) return;
    setSubtree(null);
    let live = true;
    void api.getWorkSubtree(open).then((r) => {
      if (live) setSubtree(r);
    });
    return () => {
      live = false;
    };
  }, [open]);

  if (roots.length === 0) {
    return <p className="empty">Nothing recorded yet — the graph fills in from the next pulse.</p>;
  }
  const goals = roots.filter((r) => r.ref.startsWith('issue:'));
  const loose = roots.filter((r) => !r.ref.startsWith('issue:'));
  return (
    <>
      {goals.length > 0 && (
        <RecordGoals
          goals={goals}
          rootUrls={rootUrls}
          showGoals={showGoals}
          onToggle={() => setShowGoals(!showGoals)}
        />
      )}
      {loose.length > 0 && (
        <Card>
          <CardHead title="Work with no goal" count={loose.length} />
          {loose.map((root) => (
            <RecordRoot
              key={root.ref}
              root={root}
              open={open === root.ref}
              subtree={subtree}
              now={now}
              onToggle={() => setOpen(open === root.ref ? null : root.ref)}
            />
          ))}
        </Card>
      )}
    </>
  );
}
