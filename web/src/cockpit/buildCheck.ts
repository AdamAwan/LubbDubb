export function entryScript(html: string): string | null {
  return /<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+)"/.exec(html)?.[1] ?? null;
}

export async function reloadIfRebuilt(): Promise<void> {
  const loaded = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src');
  if (!loaded) return;
  try {
    const res = await fetch('/', { cache: 'no-store' });
    const served = res.ok ? entryScript(await res.text()) : null;
    if (served && served !== loaded) location.reload();
  } catch {
    // The server is mid-restart; the next reconnect asks again.
  }
}
