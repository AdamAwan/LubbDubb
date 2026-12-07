import type { JSX, ReactNode } from 'react';

// → docs/spec/12-look.md#the-page

/** How wide a page may grow before it centres in the window. */
type PageWidth = 'reading' | 'wide' | 'full';

/** Every tab's frame: one centred column, one heading row. */
export function Page({
  title,
  count,
  blurb,
  actions,
  width = 'wide',
  className,
  children,
}: {
  title: ReactNode;
  count?: ReactNode;
  blurb?: ReactNode;
  actions?: ReactNode;
  width?: PageWidth;
  className?: string;
  children?: ReactNode;
}): JSX.Element {
  return (
    <div className={`pg pg-${width}${className === undefined ? '' : ` ${className}`}`}>
      <header className="pg-head">
        <div className="pg-titles">
          <h1 className="pg-title">{title}</h1>
          {count !== undefined && <span className="pg-count">{count}</span>}
          {actions !== undefined && <div className="pg-acts">{actions}</div>}
        </div>
        {blurb !== undefined && <p className="pg-blurb">{blurb}</p>}
      </header>
      {children}
    </div>
  );
}
