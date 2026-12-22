// Match only the supported primary language. At equal quality keep header order.
export function preferredLanguage<T extends string>(header: string | undefined, enabled: readonly T[], fallback: T): T {
  const choices = new Map<string, number>();
  for (const item of (header ?? '').toLowerCase().split(',')) {
    const match = /^([a-z]+|\*)(?:-[a-z\d-]+)?(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/u.exec(item.trim());
    if (!match) continue;
    const key = match[1]!;
    choices.set(key, Math.max(choices.get(key) ?? 0, Number(match[2] ?? 1)));
  }
  let best = fallback,
    quality = 0;
  for (const [language, weight] of choices) {
    if (weight <= quality) continue;
    const selected =
      language === '*' ? [fallback, ...enabled].find((l) => !choices.has(l)) : enabled.find((l) => l === language);
    if (selected) {
      best = selected;
      quality = weight;
    }
  }
  return best;
}
