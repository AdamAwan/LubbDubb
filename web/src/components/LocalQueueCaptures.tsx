import { useState } from 'react';
import type { JSX } from 'react';
import type { LocalQueueCaptureView } from '../types.js';
import { Button } from './button.js';

// → docs/spec/local-queue.md#in-the-cockpit

/** "2 videos · 3 screenshots", or null with none. */
function countLine(captures: readonly LocalQueueCaptureView[]): string | null {
  const videos = captures.filter((c) => c.kind === 'video').length;
  const images = captures.length - videos;
  const parts = [
    ...(videos === 0 ? [] : [`${videos} video${videos === 1 ? '' : 's'}`]),
    ...(images === 0 ? [] : [`${images} screenshot${images === 1 ? '' : 's'}`]),
  ];
  return parts.length === 0 ? null : parts.join(' · ');
}

/** A run's videos and screenshots, each labelled with the proof item it is for. */
export function CaptureGallery({ captures }: { captures: readonly LocalQueueCaptureView[] }): JSX.Element | null {
  if (captures.length === 0) return null;
  return (
    <ul className="lq-gallery">
      {captures.map((c) => (
        <li key={c.name} className={c.kind === 'video' ? 'lq-shot lq-shot-video' : 'lq-shot'}>
          {c.kind === 'video' ? (
            <video src={c.url} controls preload="metadata" />
          ) : (
            <a href={c.url} target="_blank" rel="noreferrer" title="Open the screenshot">
              <img src={c.url} alt={`Screenshot ${c.name}`} loading="lazy" />
            </a>
          )}
          <span className="lq-dim">{c.item ?? <code>{c.name}</code>}</span>
        </li>
      ))}
    </ul>
  );
}

/** A settled run's captures, folded behind a count so the Recent list stays short. */
export function FoldedCaptures({ captures }: { captures: readonly LocalQueueCaptureView[] }): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const line = countLine(captures);
  if (line === null) return null;
  return (
    <div className="lq-folded">
      <Button
        usage="local-run.expand"
        ghost
        size="small"
        className="lq-fold"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        {open ? 'Hide' : 'Show'} {line}
      </Button>
      {open && <CaptureGallery captures={captures} />}
    </div>
  );
}
