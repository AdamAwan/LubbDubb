import { api } from '../api.js';
import { errorReport, errorReportSource } from '../view/appErrorReport.js';

/**
 * Reads the error's group and sample fresh, so the copy is as of the press. `where` is an environment,
 * or text naming one. Null when the key is not held.
 */
export async function copyErrorReport(key: string, where: string | null = null): Promise<string | null> {
  const source = errorReportSource(await api.getAppErrors(), key, where);
  if (source === null) return null;
  const detail = source.group.hasDetail
    ? await api.getAppErrorDetail(source.env.environment, source.group.fingerprint).catch(() => 'failed' as const)
    : null;
  return errorReport(source, detail);
}
