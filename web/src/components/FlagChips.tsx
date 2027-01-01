import type { JSX } from 'react';
import type { AgentFlag } from '../types.js';
import { Tag } from './tag.js';
import { artifactHref } from './util.js';

// → docs/spec/cockpit.md

export function FlagChips({
  flags,
  artifactUrls,
}: {
  flags: AgentFlag[] | undefined;
  artifactUrls: Record<string, string>;
}): JSX.Element | null {
  if (!flags || flags.length === 0) return null;
  return (
    <div className="flag-chips">
      {flags.map((f) => (
        <a
          key={f.id}
          className="flag-chip"
          href={artifactHref(f, artifactUrls)}
          target="_blank"
          rel="noopener noreferrer"
          title={`${f.kind}: ${f.ref}`}
          // eslint-disable-next-line no-restricted-syntax -- a plain link; this only keeps the press off the row under it
          onClick={(e) => e.stopPropagation()}
        >
          <Tag tone="blue">
            {f.kind} · {f.label}
          </Tag>
        </a>
      ))}
    </div>
  );
}
