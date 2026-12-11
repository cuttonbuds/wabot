/**
 * Placeholder names for contacts whose real name is not known yet, e.g. "Pelanggan (+62812...)".
 * "Siswa" is the prefix used before the product went multi-tenant; contacts saved with it
 * are still treated as placeholders so a real name can replace them.
 */
const PLACEHOLDER_PREFIXES = ["Pelanggan", "Siswa"];

export function placeholderContactName(phone: string | null | undefined, lid?: string | null): string {
  return phone ? `Pelanggan (+${phone})` : `Pelanggan (WA LID: ${(lid || "").slice(-6)})`;
}

export function isPlaceholderContactName(name: string | null | undefined): boolean {
  if (!name) return true;
  return PLACEHOLDER_PREFIXES.some(
    (p) => name.startsWith(`${p} (+`) || name.startsWith(`${p} (WA LID:`)
  );
}
