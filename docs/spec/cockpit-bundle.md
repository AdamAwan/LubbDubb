---
summary: 'Cache headers for the bundle and the open tab reloading onto a new build'
area: cockpit
owns:
  - web/src/cockpit/buildCheck.ts
---

# The cockpit bundle

How the cockpit's built files are served, and how an open tab moves onto a new build. An upgrade
rebuilds `web/dist` and restarts the server ([v1 21](../v1/21-self-update.md#applying-it)); a browser
still holding the last bundle would keep its old JavaScript, and a reload could be answered from the
browser's cache, so the operator would have to force-refresh to see what they upgraded for. This adds to v1's
[SPA fallback](../v1/16-http-api.md#the-spa-fallback), which still holds.

## Invariants

- **`index.html` and every other unhashed file is served `no-cache`; files under `assets/` are served `immutable` for a year**, so a plain reload always revalidates the shell and never re-downloads a chunk. → [§](#cache-headers) · `test/appShell.test.ts`
- **An open cockpit reloads itself when its socket rejoins and the server's `index.html` names a different entry script than the one it is running.** → [§](#the-open-tab) · `test/appShell.test.ts`

## Cache headers

`serveCockpitBuild` sets `cache-control` through `@fastify/static`'s `setHeaders`, which runs after
the plugin's own default and so replaces it; `cockpitCacheControl` (`src/server/app.ts`) picks the
value from the file's path. Vite puts a content hash in every name under `assets/`, so a changed
file is a new URL and the old one can be kept forever. Everything else, the shell above all, keeps a
stable name and must be asked for again on every load; `no-cache` still lets an unchanged one come
back as a `304`.

## The open tab

A restart drops the websocket and the cockpit reconnects on its own, so the rejoin is the moment a
new build can have appeared. On every rejoin (`reconnectWatch`, never the first connect)
`reloadIfRebuilt` (`web/src/cockpit/buildCheck.ts`) fetches `/` with `cache: 'no-store'` and compares
its module script's `src` with the one in the running page. A different one means the bundle was
rebuilt, and the page reloads. A failed fetch does nothing: the server is still coming up, and the
next rejoin asks again. A restart without a rebuild serves the same entry and reloads nothing.
