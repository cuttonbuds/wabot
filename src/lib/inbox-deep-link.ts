// Link dari notifikasi handoff: /inbox?contact=<id> membuka percakapan itu.

/** Id kontak (bilangan bulat positif) dari query string, atau null bila tidak ada / tidak valid. */
export function parseContactParam(search: string): number | null {
  const raw = new URLSearchParams(search).get("contact");
  if (!raw || !/^\d+$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Link ke Live Chat yang langsung membuka percakapan kontak ini. */
export function inboxContactPath(contactId: number): string {
  return `/inbox?contact=${contactId}`;
}
