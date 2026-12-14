import { createContext, useContext, useMemo, type JSX, type ReactNode } from 'react';
import type { ListenItem, ListenerView } from '../types.js';
import { Icon } from './icons.js';

// → docs/spec/needs-you.md#every-claude-button

interface ListenRoute {
  listener: ListenerView;
  send(item: ListenItem): Promise<void>;
}

const ListenRouteContext = createContext<ListenRoute | null>(null);

/** The listen loop every Claude button sends through; the shell provides it, a bare render has none. */
export function ListenRouteProvider({ listener, send, children }: ListenRoute & { children: ReactNode }): JSX.Element {
  const route = useMemo(() => ({ listener, send }), [listener, send]);
  return <ListenRouteContext.Provider value={route}>{children}</ListenRouteContext.Provider>;
}

export function useListenRoute(): ListenRoute | null {
  return useContext(ListenRouteContext);
}

/** Drawn in place of a Claude button whose item the chat is on or has queued, so it is not sent twice. */
export function HeldMark({ held }: { held: 'on' | 'queued' }): JSX.Element {
  return (
    <span className="cn-ny-held" title="Your Claude chat already has this — no need to send it again">
      <Icon name="chat" />
      {held === 'on' ? 'Claude is on this' : 'Queued for your Claude chat'}
    </span>
  );
}
