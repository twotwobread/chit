export function buildQuantityPrompt(items: string[]) {
  const labels = items.map((item) => item.trim());
  if (
    !labels.length ||
    labels.some((label) => !label || /[=\n\r]/.test(label)) ||
    new Set(labels).size !== labels.length
  )
    return null;
  return labels.map((name) => name + ' = 0').join('\n');
}
export function readQuantityReply(items: string[], text: string) {
  if (!buildQuantityPrompt(items)) return null;
  const counts = new Map<string, string>();
  for (const line of text.trim().split(/\r?\n/)) {
    const match = /^([^=]+)=\s*(\d+)\s*$/.exec(line);
    if (!match || !Number.isSafeInteger(Number(match[2]))) return null;
    const name = match[1].trim();
    if (counts.has(name)) return null;
    counts.set(name, String(Number(match[2])));
  }
  const values = items.map((item) => counts.get(item.trim()) ?? '');
  return counts.size === items.length && values.every(Boolean) ? values : null;
}
