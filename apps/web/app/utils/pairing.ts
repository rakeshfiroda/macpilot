/** Splits a pairing fingerprint (XXXX-XXXX-XXXX) into its groups for display. */
export function fingerprintGroups(fp: string): string[] {
  const groups = fp
    .toUpperCase()
    .split(/[\s-]+/)
    .filter(Boolean);
  return groups.length > 1 ? groups : (fp.match(/.{1,4}/g) ?? []);
}
