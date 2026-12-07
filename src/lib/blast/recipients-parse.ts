// Turns spreadsheet rows / pasted text into blast recipients. Pure: runs in the browser.
import { normalizePhoneNumber } from "@/lib/phone";

export type DraftRecipient = {
  phone: string;
  name: string | null;
  contactId: number | null;
  source: "crm" | "file" | "manual";
};
export type InvalidRow = { row: number; raw: string; reason: string };
export type ParseResult = { valid: DraftRecipient[]; invalid: InvalidRow[] };

const NAME_HEADER = /^(nama|name|nama_lengkap|customer_name)$/;
// Bare "no" is left out on purpose: in Indonesian sheets it is the row-number column.
const PHONE_HEADER = /^(nomor|no_?hp|nomor_?hp|no_?wa|nomor_?wa|phone|telepon|whatsapp|wa|hp)$/;

const cell = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const headerKey = (v: unknown) => cell(v).toLowerCase().replace(/[\s.-]+/g, "_");
const looksLikePhone = (v: unknown) => cell(v).replace(/\D/g, "").length >= 8;

function rowsToRecipients(
  rows: unknown[][],
  source: DraftRecipient["source"],
  firstRowNumber = 1
): ParseResult {
  const valid: DraftRecipient[] = [];
  const invalid: InvalidRow[] = [];
  if (rows.length === 0) return { valid, invalid };

  const header = rows[0].map(headerKey);
  let nameCol = header.findIndex((h) => NAME_HEADER.test(h));
  let phoneCol = header.findIndex((h) => PHONE_HEADER.test(h));
  let start = 0;

  if (phoneCol >= 0) {
    start = 1;
  } else {
    const sample = rows.find((r) => r.some((c) => cell(c))) ?? [];
    if (sample.length >= 2 && looksLikePhone(sample[1]) && !looksLikePhone(sample[0])) {
      nameCol = 0;
      phoneCol = 1;
    } else {
      nameCol = -1;
      phoneCol = 0;
    }
  }

  for (let i = start; i < rows.length; i++) {
    const row = rows[i] ?? [];
    if (!row.some((c) => cell(c))) continue;
    const raw = cell(row[phoneCol]);
    const phone = normalizePhoneNumber(raw);
    if (!phone) {
      invalid.push({
        row: i + firstRowNumber,
        raw,
        reason: raw ? "Format nomor tidak valid" : "Nomor kosong",
      });
      continue;
    }
    const name = nameCol >= 0 ? cell(row[nameCol]) || null : null;
    valid.push({ phone, name, contactId: null, source });
  }
  return { valid, invalid };
}

export function parseRecipientRows(rows: unknown[][]): ParseResult {
  return rowsToRecipients(rows, "file");
}

/** Minimal CSV parser: `,` or `;` delimiter (auto-detected), double-quoted fields. */
export function parseCsvText(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** One recipient per line: `nama, nomor` or just `nomor` (`,` `;` or tab). */
export function parseManualInput(text: string): ParseResult {
  const rows = text
    .split(/\r?\n/)
    .map((line) => line.split(/[,;\t]/).map((s) => s.trim()))
    .map((parts) => (parts.length >= 2 ? [parts[0], parts.slice(1).join("")] : ["", parts[0]]));
  const valid: DraftRecipient[] = [];
  const invalid: InvalidRow[] = [];
  rows.forEach(([name, raw], i) => {
    if (!name && !raw) return;
    const phone = normalizePhoneNumber(raw);
    if (!phone) invalid.push({ row: i + 1, raw: raw || name, reason: "Format nomor tidak valid" });
    else valid.push({ phone, name: name || null, contactId: null, source: "manual" });
  });
  return { valid, invalid };
}

/** Dedupe by normalized phone; a CRM entry (with contactId) wins over file/manual ones. */
export function mergeRecipients(...lists: DraftRecipient[][]): DraftRecipient[] {
  const byPhone = new Map<string, DraftRecipient>();
  for (const list of lists) {
    for (const r of list) {
      const existing = byPhone.get(r.phone);
      if (!existing || (r.contactId && !existing.contactId)) byPhone.set(r.phone, r);
    }
  }
  return [...byPhone.values()];
}
