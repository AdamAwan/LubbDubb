import { useEffect, useState, type JSX } from 'react';
import { api } from '../api.js';
import type { PlanPicture as Picture } from '../types.js';

// → docs/spec/cockpit.md#the-picture

/**
 * The sketch is an agent's markup, so it is drawn with no scripts, no origin and nothing to load. The
 * colours are the browser's own: the page inside belongs to the product being drawn, not the cockpit.
 */
const FRAME_HEAD =
  `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" ` +
  `content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">` +
  `<style>html{color-scheme:light;background:Canvas;color:CanvasText;font:14px/1.4 system-ui,sans-serif}` +
  `body{margin:12px}a,button,input,select{pointer-events:none}` +
  `[data-criterion]{position:relative;outline:2px solid Highlight;outline-offset:2px}` +
  `[data-criterion]::after{content:attr(data-criterion);position:absolute;top:-10px;right:-10px;min-width:18px;` +
  `padding:0 5px;box-sizing:border-box;border-radius:9px;font:600 11px/18px system-ui,sans-serif;text-align:center;` +
  `background:Highlight;color:HighlightText;z-index:1}</style>`;

export function PlanPicture({ planId, updatedAt }: { planId: string; updatedAt: string }): JSX.Element | null {
  const [picture, setPicture] = useState<Picture | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    api.getPlanPicture(planId).then(
      (next) => {
        if (!live) return;
        setPicture(next);
        setFailed(null);
      },
      (err: unknown) => {
        if (live) setFailed((err as Error).message);
      },
    );
    return () => {
      live = false;
    };
  }, [planId, updatedAt]);
  if (failed !== null) return <p className="muted small">The picture did not load: {failed}</p>;
  if (picture === null) return null;
  return (
    <div className={picture.before === null ? 'pc-picture pc-picture-one' : 'pc-picture'}>
      {picture.before !== null && <Side label="Today" kind={picture.kind} body={picture.before} />}
      <Side label="After this plan" kind={picture.kind} body={picture.after} />
    </div>
  );
}

function Side({ label, kind, body }: { label: string; kind: Picture['kind']; body: string }): JSX.Element {
  return (
    <figure className="pc-side">
      <figcaption className="pc-label">{label}</figcaption>
      {kind === 'html' ? (
        <iframe className="pc-frame" title={label} sandbox="" srcDoc={FRAME_HEAD + body} tabIndex={-1} />
      ) : (
        <pre className="pc-text">{body}</pre>
      )}
    </figure>
  );
}
