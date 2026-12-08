import { useEffect, useRef, type JSX, type ReactNode } from 'react';
import { classes } from '../components/classes.js';

/** Clicks that never shut the callout: on it, on a stop that picks an ask, or on a popup it opened. */
const INSIDE = '.cn-gl-signal, .cn-gl-title, [role="menu"], [role="dialog"], dialog';

export interface CalloutControl {
  enlarged: boolean;
  onClose: () => void;
  onShrink: () => void;
}

/** The selected ask, floated under its train; the rows below stay where they are. Enlarged, it sits centred over a dimmed page. */
export function Callout({
  at,
  control,
  children,
}: {
  at: { x: number; y: number };
  control: CalloutControl;
  children: ReactNode;
}): JSX.Element {
  const card = useRef<HTMLDivElement>(null);
  const latest = useRef(control);
  latest.current = control;
  useEffect(() => {
    if (!control.enlarged) card.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [at.x, at.y, control.enlarged]);
  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      const target = e.target instanceof Element ? e.target : null;
      if (target === null || card.current?.contains(target) === true || target.closest(INSIDE) !== null) return;
      if (latest.current.enlarged) latest.current.onShrink();
      else latest.current.onClose();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);
  if (control.enlarged) {
    return (
      <div className="cn-gl-callout-shade">
        <div ref={card} className="cn-gl-callout cn-gl-callout-big" role="group">
          {children}
        </div>
      </div>
    );
  }
  const pct = at.x / 10;
  const right = pct > 50;
  const style = {
    top: at.y,
    ...(right ? { right: `calc(${String(100 - pct)}% - 40px)` } : { left: `calc(${String(pct)}% - 40px)` }),
  };
  return (
    <div ref={card} className={classes('cn-gl-callout', right && 'cn-gl-callout-right')} style={style} role="group">
      <i className="cn-gl-callout-tip" aria-hidden="true" />
      {children}
    </div>
  );
}
