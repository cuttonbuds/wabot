/**
 * Normalizes Indonesian and international phone numbers:
 * - Removes spaces, dashes, symbols
 * - Converts 08xx -> 628xx
 * - Converts 8xx (if 9+ digits) -> 628xx
 * - Leaves standard international numbers clean
 *
 * Pure and dependency-free so it can run on the server and in the browser.
 */
export function normalizePhoneNumber(rawPhone: string | number | null | undefined): string | null {
  if (rawPhone === null || rawPhone === undefined || rawPhone === "") return null;
  let digits = rawPhone.toString().replace(/\D/g, "");
  if (!digits) return null;

  if (digits.startsWith("08")) {
    digits = "62" + digits.slice(1);
  } else if (digits.startsWith("8") && digits.length >= 9 && digits.length <= 13) {
    digits = "62" + digits;
  }

  if (digits.length < 8 || digits.length > 20) {
    return null;
  }

  return digits;
}
