import { createContext, useContext, useMemo, type JSX, type ReactNode } from 'react';
import type { ListenItem, ListenerView } from '../types.js';

// → docs/spec/11-needs-you.md#every-claude-button

interface ListenRoute {
  state: ListenerView['state'];
  send(item: ListenItem): Promise<void>;
}

const ListenRouteContext = createContext<ListenRoute | null>(null);

/** The listen loop every Claude button sends through; the shell provides it, a bare render has none. */
export function ListenRouteProvider({ state, send, children }: ListenRoute & { children: ReactNode }): JSX.Element {
  const route = useMemo(() => ({ state, send }), [state, send]);
  return <ListenRouteContext.Provider value={route}>{children}</ListenRouteContext.Provider>;
}

export function useListenRoute(): ListenRoute | null {
  return useContext(ListenRouteContext);
}
