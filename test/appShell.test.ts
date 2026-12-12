import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cockpitCacheControl, wantsAppShell } from '../src/server/app.js';
import { entryScript } from '../web/src/cockpit/buildCheck.js';

test('deep links into the cockpit get the app shell', () => {
  for (const url of ['/', '/goals/42', '/agents', '/issues/ABC-1?tab=parts', '/pets/pip#top']) {
    assert.equal(wantsAppShell(url), true, url);
  }
});

test('a request for a file that is gone is a miss, not the shell', () => {
  for (const url of [
    '/assets/index-krbk1FXB.js',
    '/assets/index-pk2dTO2V.css',
    '/favicon.ico',
    '/assets/index-old.js?v=2',
  ]) {
    assert.equal(wantsAppShell(url), false, url);
  }
});

test('the API and socket prefixes keep their own 404', () => {
  assert.equal(wantsAppShell('/api/state'), false);
  assert.equal(wantsAppShell('/api/nope?x=1'), false);
  assert.equal(wantsAppShell('/ws'), false);
});

test('hashed assets are cached for good, everything else revalidates', () => {
  assert.equal(cockpitCacheControl('/srv/web/dist/assets/index-krbk1FXB.js'), 'public, max-age=31536000, immutable');
  assert.equal(
    cockpitCacheControl('C:\\srv\\web\\dist\\assets\\index-pk2dTO2V.css'),
    'public, max-age=31536000, immutable',
  );
  for (const path of ['/srv/web/dist/index.html', '/srv/web/dist/favicon.svg', '/srv/web/dist/ado-bridge.html']) {
    assert.equal(cockpitCacheControl(path), 'no-cache', path);
  }
});

test('the entry script is read from a built index.html', () => {
  const html =
    '<head><script>var x</script></head><body><script type="module" crossorigin src="/assets/index-AbC123.js"></script></body>';
  assert.equal(entryScript(html), '/assets/index-AbC123.js');
  assert.equal(entryScript('<html></html>'), null);
});
