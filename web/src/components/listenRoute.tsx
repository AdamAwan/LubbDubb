import { createContext, useContext, useMemo, type JSX, type ReactNode } from 'react';
import type { ListenItem, ListenerView } from '../types.js';

// → docs/spec/needs-you.md#every-claude-button

interface ListenRoute {
  listener: ListenerView;
  send(item: ListenItem, again?: boolean): Promise<void>;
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
