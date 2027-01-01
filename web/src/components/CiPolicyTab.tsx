import { useEffect, useState } from 'react';
import { Table, Text } from '@mantine/core';
import { api } from '../api.js';
import type { CiPolicyDescription, CiRuleDescription, PolicyKindDescription } from '../types.js';
import { Card, CardHead } from './kit.js';
import { Tag, type TagTone } from './tag.js';

// → docs/spec/cockpit.md

export function CiPolicyTab() {
  const [policy, setPolicy] = useState<CiPolicyDescription | null>(null);

  useEffect(() => {
    let live = true;
    void api.getCiPolicy().then((p) => {
      if (live) setPolicy(p.policy);
    });
    return () => {
      live = false;
    };
  }, []);

  if (!policy) return <div className="muted">Loading…</div>;

  return (
    <>
      <Card>
        <CardHead title="Check rules" count={policy.rules.length} note="the first match wins" />
        <p className="pn-note">
          What the harness does about <em>which</em> check, and in <em>which state</em>. Ordered — the first rule whose
          glob matches the check <em>and</em> whose states include the state it is in wins. Read-only: edit{' '}
          <code>ci.checks</code> in <code>lubbdubb.config.json</code> and restart to change one.
        </p>

        {policy.rules.length === 0 ? (
          <p className="pn-note">
            No <code>ci.checks</code> rules are configured, so every failing check takes the unmatched routing below —
            the harness dispatches a code agent at each one.
          </p>
        ) : (
          <div className="pn-scroll">
            <Table className="pn-table">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>#</Table.Th>
                  <Table.Th>Check name matches</Table.Th>
                  <Table.Th>In state</Table.Th>
                  {/* Still labelled by the config key, `onFailure`, rather than by what it
                      now means ("on match"): the column an operator is looking for is the
                      one named after the field they type. */}
                  <Table.Th>On failure</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {policy.rules.map((rule, i) => (
                  <CiRuleRow key={`${i}-${rule.match}`} index={i} rule={rule} />
                ))}
              </Table.Tbody>
            </Table>
          </div>
        )}
      </Card>

      <Card>
        <CardHead title="No rule matches">
          <ActionChip action={policy.unmatched} />
        </CardHead>
        <p className="pn-note">
          What a failing check that matches <strong>no rule above</strong> gets. That is deliberate — a CI job added
          next week is fixed by the harness rather than silently parking every red PR forever. A check in any{' '}
          <em>other</em> state that matches no rule does nothing at all: watching one is opt-in, per rule, through{' '}
          <code>states</code>.
        </p>
      </Card>

      {policy.policyKinds && (
        <Card>
          <CardHead title="Branch policies surfaced as checks" />
          <p className="pn-note">
            Azure DevOps branch-policy evaluations reach <code>ci.checks</code> only in the modes below.{' '}
            <code>check</code> is an ordinary check a rule can claim; <code>advisory</code> is visible but can never
            dispatch or escalate; <code>off</code> is not emitted at all. Set them under{' '}
            <code>azureDevOps.policyChecks</code>.
          </p>
          <Table className="pn-table">
            <Table.Tbody>
              {policy.policyKinds.map((kind) => (
                <PolicyKindRow key={kind.kind} kind={kind} />
              ))}
            </Table.Tbody>
          </Table>
        </Card>
      )}
    </>
  );
}

function CiRuleRow({ index, rule }: { index: number; rule: CiRuleDescription }) {
  return (
    <Table.Tr>
      <Table.Td>{index + 1}</Table.Td>
      <Table.Td>
        <code>{rule.match}</code>
      </Table.Td>
      <Table.Td>
        <b>{rule.states.join(', ')}</b>
        {/* The same reason `inherited` is shipped: a rule that names no states
            watches failing alone, and one that names `pending` has *stopped*
            claiming the check when it goes red — neither is legible from the file. */}
        {rule.statesInherited
          ? ' — inherited; the rule sets no states'
          : !rule.states.includes('failing') && ' — a failure of this check falls through to a later rule'}
      </Table.Td>
      <Table.Td>
        <ActionChip action={rule.onFailure} />
        {rule.urgent && (
          <>
            {' '}
            <Tag tone="amber">Urgent</Tag>
          </>
        )}
        {/* The whole reason the server ships `inherited`: an operator reading the
            file sees no `onFailure` and has no way to know the omission means
            "leave it alone" rather than "fall through to the default dispatch". */}
        {rule.inherited && ' — inherited; the rule sets no onFailure'}
        {rule.guidance !== null && (
          <Text fz="sm" c="dimmed" mt={4}>
            {rule.guidance}
          </Text>
        )}
      </Table.Td>
    </Table.Tr>
  );
}

function PolicyKindRow({ kind }: { kind: PolicyKindDescription }) {
  return (
    <Table.Tr>
      <Table.Td>
        <code>{kind.kind}</code>
      </Table.Td>
      <Table.Td>
        {kind.isDefault ? kind.mode : <b>{kind.mode}</b>}
        {kind.isDefault && ' — default'}
      </Table.Td>
    </Table.Tr>
  );
}

function ActionChip({ action }: { action: CiRuleDescription['onFailure'] }) {
  const tone: TagTone | undefined = action === 'dispatch' ? 'green' : action === 'escalate' ? 'amber' : undefined;
  return <Tag tone={tone}>{action}</Tag>;
}
