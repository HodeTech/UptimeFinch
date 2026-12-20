/** Persisted identifiers and signatures use the same UTF-16 order in every locale. */
export function compareIdentifiers(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}
