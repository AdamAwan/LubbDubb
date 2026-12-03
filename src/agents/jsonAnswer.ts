// → docs/spec/14-priorities.md#the-answer

export function lastJsonObject(text: string): unknown {
  const fences = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]!);
  for (const body of fences.reverse()) {
    const parsed = tryParse(body);
    if (parsed !== null) return parsed;
  }
  const end = text.lastIndexOf('}');
  for (let start = text.indexOf('{'); start !== -1 && start < end; start = text.indexOf('{', start + 1)) {
    const parsed = tryParse(text.slice(start, end + 1));
    if (parsed !== null) return parsed;
  }
  return null;
}

function tryParse(body: string): unknown {
  try {
    const value: unknown = JSON.parse(body);
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
  } catch {
    // Not JSON; the caller tries the next candidate.
    return null;
  }
}
