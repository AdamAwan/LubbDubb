import { z } from 'zod';
import { absentOr, strictObject } from '../../schemaErrors.js';
import type { LocalValidationFinding, LocalValidationResult } from '../../types.js';

// → docs/spec/validation.md#local-validation

export const LOCAL_VALIDATION_RESULTS = [
  'passed',
  'failed',
  'blocked',
  'skipped',
] as const satisfies readonly LocalValidationResult[];

const FindingSchema = strictObject(
  {
    title: z.string().trim().min(1, 'every finding needs a title'),
    detail: z.string().trim().min(1, 'every finding needs a detail — what you did and what happened'),
    severity: z.enum(['blocker', 'defect', 'nit'], {
      error: 'severity must be "blocker", "defect" or "nit"',
    }),
    url: z.string().trim().min(1).nullish(),
    screenshot: z
      .string()
      .trim()
      .min(1)
      .refine((name) => !/[\\/]/.test(name) && name !== '..', 'screenshot is a file name, not a path')
      .nullish(),
  },
  'a finding declares "title", "detail", "severity", and optionally "url" and "screenshot"',
);

const ReportSchema = strictObject(
  {
    result: z.enum(LOCAL_VALIDATION_RESULTS, {
      error: 'result must be "passed", "failed", "blocked" or "skipped"',
    }),
    summary: z
      .string(absentOr('summary is required — say what you did and what you saw'))
      .trim()
      .min(1, 'summary is required — say what you did and what you saw'),
    findings: z.array(FindingSchema).default([]),
    visited: z.array(z.string().trim().min(1)).default([]),
    setup: z
      .array(z.string().trim().min(1, 'a setup entry says what you changed — an empty one says nothing'))
      .default([]),
  },
  'a report declares "result", "summary", "findings", "visited" and "setup" — which validation is decided by what you were dispatched to run',
);

type ParsedReport = z.infer<typeof ReportSchema>;

interface LocalValidationReport {
  result: LocalValidationResult;
  summary: string;
  findings: LocalValidationFinding[];
  visited: string[];
  setup: string[];
}

export function validateLocalValidationReport(
  args: unknown,
): { ok: true; report: LocalValidationReport } | { ok: false; error: string } {
  const parsed = ReportSchema.safeParse(args);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, error: first ? first.message : 'the report could not be read' };
  }
  const data: ParsedReport = parsed.data;
  if (data.result === 'failed' && data.findings.length === 0)
    return {
      ok: false,
      error:
        'a "failed" report needs at least one finding — an agent is dispatched to fix what you list, and it ' +
        'cannot act on a verdict with nothing in it. If you could not get far enough to say what is wrong, ' +
        'report "blocked" and say what stopped you.',
    };
  return {
    ok: true,
    report: {
      result: data.result,
      summary: data.summary,
      findings: data.findings.map((finding) => ({
        title: finding.title,
        detail: finding.detail,
        severity: finding.severity,
        url: finding.url ?? null,
        screenshot: finding.screenshot ?? null,
      })),
      visited: data.visited,
      setup: data.setup,
    },
  };
}
