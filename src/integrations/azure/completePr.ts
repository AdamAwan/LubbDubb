import type { MergeMethod, SendResult } from '../../sink/actionSink.js';
import type { AzureDevOpsApi } from './azureDevOpsApi.js';

// → docs/spec/15-integrations.md

export async function completePr(
  api: AzureDevOpsApi,
  prNumber: number,
  commit: string | undefined,
  method: MergeMethod,
): Promise<SendResult> {
  if (!commit) throw new Error(`no known merge commit for PR ${prNumber}; snapshot it before merging`);
  const result = await api.completePullRequest(prNumber, commit, method);
  return { ok: result.status === 'completed' || result.status === 'queued', ref: result.status };
}
