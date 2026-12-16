import type { JSX, ReactNode } from 'react';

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
      <h2 className="cn-ins-gh">{title}</h2>
      <p className="cn-ins-gwhy">{why}</p>
      {children}
    </div>
  );
}

export function HowToRead({ children }: { children: ReactNode }): JSX.Element {
  return <p className="cn-ins-read">{children}</p>;
}
