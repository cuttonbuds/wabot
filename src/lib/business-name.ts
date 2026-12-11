/** A tenant's business name (UserProfile.businessName), trimmed; null when blank so callers use neutral wording. */
export function cleanBusinessName(name: string | null | undefined): string | null {
  const t = typeof name === "string" ? name.trim() : "";
  return t ? t : null;
}
