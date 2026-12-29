// Keys are persisted in previews, revisions and the private reader projection.
export const designs = ['layers', 'comic', 'desktop', 'xray'] as const;
export type Design = (typeof designs)[number];
export const defaultDesign = designs[0];
export function isDesign(value: unknown): value is Design {
  const choices: readonly unknown[] = designs;
  return choices.includes(value);
}
