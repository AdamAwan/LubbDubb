import { useState } from 'react';
import { Switch } from '@mantine/core';
import {
  loadNotifyPrefs,
  notifyPermission,
  NOTIFY_CATEGORIES,
  requestNotifyPermission,
  saveNotifyPrefs,
  sendTestNotification,
  type NotifyPrefs,
  type NotifyTestResult,
} from '../cockpit/notify.js';
import { Button } from './button.js';
import { Card, CardHead } from './kit.js';

// → docs/spec/cockpit.md

const NOTIFY_TEST_WORDING: Record<NotifyTestResult, string> = {
  sent: 'Sent. If nothing appeared, the browser accepted it and your desktop dropped it — check Do Not Disturb or focus mode, and this browser’s own entry in the system notification settings.',
  undelivered:
    'The browser accepted it and then reported it could not be shown. That is the desktop refusing it, not the cockpit.',
  blocked: 'This browser is not granting notifications to the cockpit, so nothing can be raised.',
  unsupported: 'This browser has no Notification API.',
  failed: 'This browser refused to construct the notification.',
};

export function NotificationSettings() {
  const [prefs, setPrefs] = useState<NotifyPrefs>(() => loadNotifyPrefs());
  const [permission, setPermission] = useState(() => notifyPermission());
  const [asked, setAsked] = useState(false);
  const [test, setTest] = useState<NotifyTestResult | null>(null);

  const write = (next: NotifyPrefs) => {
    setPrefs(next);
    saveNotifyPrefs(next);
  };

  const turnOn = async () => {
    setAsked(true);
    const granted = await requestNotifyPermission();
    setPermission(granted);
    if (granted === 'granted') write({ ...prefs, enabled: true });
  };

  const runTest = () => {
    setPermission(notifyPermission());
    setTest(sendTestNotification(() => setTest('undelivered')));
  };

  if (permission === 'unsupported') {
    return (
      <Card>
        <CardHead title="Notifications" />
        <p className="pn-note">This browser has no Notification API, so the cockpit cannot raise one.</p>
      </Card>
    );
  }

  return (
    <Card>
      <CardHead title="Notifications" />
      <p className="pn-note">
        Raised while the cockpit is open but not in front of you — a backgrounded tab or another window counts, a closed
        one does not. Nothing leaves this machine.
      </p>

      {permission === 'denied' && (
        <p className="pn-note">
          This browser is blocking notifications for the cockpit. Allow them in its site settings; the harness cannot
          ask again once refused.
        </p>
      )}

      {asked && permission === 'default' && (
        <p className="pn-note">
          The browser closed the request without answering it, so nothing is granted and nothing is blocked. Firefox
          does this with no prompt at all when <em>Block new requests asking to allow notifications</em> is ticked under
          Settings → Privacy &amp; Security → Permissions → Notifications; clear it, or add this site there by hand, and
          press the button again.
        </p>
      )}

      {permission === 'granted' ? (
        <GrantedControls prefs={prefs} write={write} onTest={runTest} />
      ) : (
        <div className="pn-foot">
          <Button
            tone="primary"
            size="small"
            usage="notification.edit"
            disabled={permission === 'denied'}
            onClick={() => void turnOn()}
          >
            Enable notifications
          </Button>
        </div>
      )}

      {test !== null && <p className="pn-note">{NOTIFY_TEST_WORDING[test]}</p>}
    </Card>
  );
}

function GrantedControls({
  prefs,
  write,
  onTest,
}: {
  prefs: NotifyPrefs;
  write: (next: NotifyPrefs) => void;
  onTest: () => void;
}) {
  return (
    <>
      <div className="pn-row">
        <Switch
          color="blue"
          label={<b>Notify me</b>}
          checked={prefs.enabled}
          onChange={(e) => write({ ...prefs, enabled: e.target.checked })}
        />
      </div>
      {prefs.enabled &&
        NOTIFY_CATEGORIES.map((cat) => (
          <div className="pn-row" key={cat.id}>
            <Switch
              color="blue"
              label={
                <>
                  <b>{cat.label}</b> — {cat.blurb}
                </>
              }
              checked={prefs.categories[cat.id]}
              onChange={(e) => write({ ...prefs, categories: { ...prefs.categories, [cat.id]: e.target.checked } })}
            />
          </div>
        ))}
      <div className="pn-foot">
        <Button size="small" usage="notification.send" onClick={onTest}>
          Send a test notification
        </Button>
      </div>
    </>
  );
}
