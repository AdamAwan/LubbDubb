import type { JSX, ReactNode } from 'react';

// → docs/spec/cockpit.md

export function Label({
  face,
  title,
  children,
}: {
  face?: 'console';
  title?: string;
  children: ReactNode;
}): JSX.Element {
  const base = face === 'console' ? 'cn-lb' : 'lb';
  return (
    <span className={base} title={title}>
      {children}
    </span>
  );
}
