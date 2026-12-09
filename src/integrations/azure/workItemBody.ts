import type { IssueField } from '../../sink/actionSink.js';

// → docs/spec/15-integrations.md#where-a-work-items-body-lives

const DESCRIPTION_FIELD = 'System.Description';
const REPRO_STEPS_FIELD = 'Microsoft.VSTS.TCM.ReproSteps';

const BODY_FIELD_BY_TYPE: ReadonlyMap<string, string> = new Map([['bug', REPRO_STEPS_FIELD]]);

const ACCEPTANCE_CRITERIA_FIELD = 'Microsoft.VSTS.Common.AcceptanceCriteria';

export function workItemBodyField(type: string): string {
  return BODY_FIELD_BY_TYPE.get(type.trim().toLowerCase()) ?? DESCRIPTION_FIELD;
}

/** The field a suggested change to one part of a work item writes. */
export function workItemField(field: IssueField, type: string): string {
  if (field === 'title') return 'System.Title';
  if (field === 'acceptanceCriteria') return ACCEPTANCE_CRITERIA_FIELD;
  return workItemBodyField(type);
}

const NAMED_BODY_FIELDS: ReadonlyArray<readonly [string, string]> = [
  [DESCRIPTION_FIELD, 'Description'],
  [REPRO_STEPS_FIELD, 'Repro steps'],
  [ACCEPTANCE_CRITERIA_FIELD, 'Acceptance criteria'],
  ['Microsoft.VSTS.TCM.SystemInfo', 'System info'],
];

const NEVER_BODY_FIELDS = new Set(['System.Title', 'System.Tags', 'System.History']);

const RICH_TEXT = /<\/?(?:p|div|br|ul|ol|li|h[1-6]|span|table|tr|td|strong|b|em|i|a|pre|code|img)\b[^>]*>/i;

export function composeWorkItemBody(
  fields: Record<string, unknown>,
  harnessFields: ReadonlySet<string> = new Set(),
): string {
  const named = new Set(NAMED_BODY_FIELDS.map(([name]) => name));
  const sections: Array<{ heading: string; html: string }> = [];
  for (const [name, heading] of NAMED_BODY_FIELDS) {
    const html = text(fields[name]);
    if (html !== '') sections.push({ heading, html });
  }
  for (const [name, value] of Object.entries(fields)) {
    if (named.has(name) || NEVER_BODY_FIELDS.has(name) || harnessFields.has(name)) continue;
    const html = text(value);
    if (html !== '' && RICH_TEXT.test(html)) sections.push({ heading: fieldHeading(name), html });
  }
  if (sections.length === 0) return '';
  const [only] = sections;
  if (sections.length === 1 && only!.heading === 'Description') return only!.html;
  return sections.map((s) => `<h3>${s.heading}</h3>\n${s.html}`).join('\n');
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function fieldHeading(name: string): string {
  const leaf = name.slice(name.lastIndexOf('.') + 1);
  const spaced = leaf.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}
