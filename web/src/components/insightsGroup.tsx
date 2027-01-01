import type { JSX, ReactNode } from 'react';
import { Card, CardHead } from './kit.js';
import { Tag } from './tag.js';

// → docs/spec/insights.md#the-page

export function InsightsGroup({
  title,
  why,
  children,
}: {
  title: string;
  why: string;
  children: ReactNode;
}): JSX.Element {
  return (
    <div className="cn-ins-group">
      <header>
        <h2 className="cn-ins-gh">{title}</h2>
        <p className="cn-ins-gwhy">{why}</p>
      </header>
      {children}
    </div>
  );
}

/** One section: a card with its name, a quiet note, and how to read it. `flush` is for rows and tables, which hold their own inset. */
export function InsightsSection({
  title,
  note,
  read,
  acts,
  flush = false,
  children,
}: {
  title?: string;
  note?: ReactNode;
  read?: ReactNode;
  acts?: ReactNode;
  flush?: boolean;
  children: ReactNode;
}): JSX.Element {
  return (
    <Card className="cn-ins-sec">
      {title !== undefined && (
        <CardHead title={title} note={note}>
          {acts}
        </CardHead>
      )}
      {read !== undefined && <p className="cn-ins-read">{read}</p>}
      {flush ? children : <div className="cn-ins-body">{children}</div>}
    </Card>
  );
}

/** A name, the number it stands for and a line under it, in the attention tone when it slipped. */
export function Figure({
  label,
  value,
  worse = false,
  className,
  children,
}: {
  label: string;
  value: ReactNode;
  worse?: boolean;
  className?: string;
  children?: ReactNode;
}): JSX.Element {
  return (
    <div className={className}>
      <div className="cn-ins-lb">
        {label}
        {worse && <Verdict worse />}
      </div>
      <div className={worse ? 'cn-ins-vl cn-ins-attn' : 'cn-ins-vl'}>{value}</div>
      <div className="cn-ins-was">{children}</div>
    </div>
  );
}

export function Verdict({ worse }: { worse: boolean }): JSX.Element {
  return (
    <Tag tone={worse ? 'amber' : 'green'} quiet>
      {worse ? 'Worse' : 'Fine'}
    </Tag>
  );
}
