import { prisma } from "@/lib/prisma";
import { getWahaChats, getWahaLidMappings } from "@/lib/waha";
import { validateAndCleanCustomerName } from "@/lib/ai-agent";
import { isPlaceholderContactName, placeholderContactName } from "@/lib/contact-placeholder";

const PAGE_SIZE = 100;
const DEFAULT_MAX_CHATS = 2000;
const MAX_LID_PAGES = 100;

export class WhatsAppImportError extends Error {}

export type WhatsAppImportResult = {
  /** Chats read from WAHA (groups and channels included). */
  scanned: number;
  created: number;
  /** Existing contacts that got a real name or their LID filled in. */
  updated: number;
  /** Existing contacts left as they were. */
  skipped: number;
  /** @lid chats with no phone number in WAHA yet; saved under the LID. */
  unresolvedLids: number;
  /** True when the maxChats limit stopped the scan before the last chat. */
  truncated: boolean;
};

type Candidate = {
  phone: string | null;
  lid: string | null;
  name: string | null;
  lastAt: Date | null;
};

type WahaChat = {
  id?: unknown;
  name?: string | null;
  lastMessage?: { timestamp?: number } | null;
  conversationTimestamp?: number;
  timestamp?: number;
  _chat?: { name?: string | null } | null;
};

const digits = (s: string) => s.replace(/\D/g, "");

/** Personal chat ids only: 628..@c.us (or @s.whatsapp.net) and 123..@lid. */
function parseChatId(rawId: unknown): { phone: string | null; lid: string | null } | null {
  const id = typeof rawId === "string" ? rawId : (rawId as { _serialized?: unknown } | null)?._serialized;
  if (typeof id !== "string") return null;
  const clean = id.trim().replace(/:\d+@/, "@");
  if (clean.endsWith("@c.us") || clean.endsWith("@s.whatsapp.net")) {
    const phone = digits(clean.split("@")[0]);
    return phone.length >= 8 && phone.length <= 15 ? { phone, lid: null } : null;
  }
  if (clean.endsWith("@lid")) {
    const lid = digits(clean.split("@")[0]);
    return lid ? { phone: null, lid } : null;
  }
  return null; // @g.us, @newsletter, status@broadcast, ...
}

function isPlaceholderName(name: string | null | undefined): boolean {
  return isPlaceholderContactName(name);
}

function placeholderName(c: Candidate): string {
  return placeholderContactName(c.phone, c.lid);
}

async function readChats(session: string, maxChats: number) {
  const chats: WahaChat[] = [];
  let truncated = false;
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await getWahaChats(session, { limit: PAGE_SIZE, offset });
    if (!page.ok) {
      if (offset === 0) {
        throw new WhatsAppImportError(
          `WAHA tidak mengembalikan daftar chat (${page.error}). Pastikan WhatsApp terhubung dan store ` +
            `NOWEB aktif untuk sesi ini; sesi yang dibuat sebelum store diaktifkan perlu logout lalu scan QR ulang.`,
        );
      }
      break; // keep what was read so far
    }
    const room = maxChats - chats.length;
    chats.push(...page.chats.slice(0, room));
    if (page.chats.length > room) {
      truncated = true;
      break;
    }
    if (page.chats.length < PAGE_SIZE) break;
    if (chats.length >= maxChats) {
      truncated = true;
      break;
    }
  }
  return { chats, truncated };
}

async function readLidMap(session: string): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (let i = 0; i < MAX_LID_PAGES; i++) {
    const page = await getWahaLidMappings(session, { limit: PAGE_SIZE, offset: i * PAGE_SIZE });
    if (!page) break;
    for (const m of page) {
      const lid = typeof m?.lid === "string" ? digits(m.lid.split("@")[0]) : "";
      const pn = typeof m?.pn === "string" ? digits(m.pn.split("@")[0]) : "";
      if (lid && pn) map.set(lid, pn);
    }
    if (page.length < PAGE_SIZE) break;
  }
  return map;
}

/**
 * Imports the session's personal WhatsApp chats (synced by the NOWEB store)
 * into the user's Leads CRM. New contacts start as Cold / NEW_LEAD and AI
 * handled; existing contacts only get a missing real name or LID filled in,
 * their lead data is never touched.
 */
export async function importWhatsAppChats(
  userId: string,
  session: string,
  options?: { maxChats?: number },
): Promise<WhatsAppImportResult> {
  const { chats, truncated } = await readChats(session, options?.maxChats ?? DEFAULT_MAX_CHATS);

  const parsed: Candidate[] = [];
  for (const chat of chats) {
    const ids = parseChatId(chat?.id);
    if (!ids) continue;
    const ts = Number(chat?.lastMessage?.timestamp ?? chat?.conversationTimestamp ?? chat?.timestamp);
    parsed.push({
      ...ids,
      name: validateAndCleanCustomerName(chat?.name ?? chat?._chat?.name ?? null),
      lastAt: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : null,
    });
  }

  let unresolvedLids = 0;
  if (parsed.some((c) => c.lid)) {
    const lidMap = await readLidMap(session);
    for (const c of parsed) {
      if (c.lid && !c.phone) {
        c.phone = lidMap.get(c.lid) ?? null;
        if (!c.phone) unresolvedLids++;
      }
    }
  }

  // One person can show up both as a @c.us and a @lid chat.
  const byKey = new Map<string, Candidate>();
  for (const c of parsed) {
    const key = c.phone ?? `lid:${c.lid}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { ...c });
      continue;
    }
    prev.lid = prev.lid ?? c.lid;
    prev.name = prev.name ?? c.name;
    if (c.lastAt && (!prev.lastAt || c.lastAt > prev.lastAt)) prev.lastAt = c.lastAt;
  }
  const candidates = [...byKey.values()];
  if (candidates.length === 0) {
    return { scanned: chats.length, created: 0, updated: 0, skipped: 0, unresolvedLids, truncated };
  }

  const phones = candidates.map((c) => c.phone ?? c.lid!).filter(Boolean);
  const lids = candidates.map((c) => c.lid).filter((l): l is string => Boolean(l));
  const existing = await prisma.contact.findMany({
    where: {
      userId,
      OR: [{ phoneNumber: { in: phones } }, ...(lids.length ? [{ whatsappLid: { in: lids } }] : [])],
    },
    select: { id: true, phoneNumber: true, whatsappLid: true, customerName: true },
  });
  const byPhone = new Map(existing.map((e) => [e.phoneNumber, e]));
  const byLid = new Map(existing.filter((e) => e.whatsappLid).map((e) => [e.whatsappLid!, e]));

  let updated = 0;
  let skipped = 0;
  const toCreate: Candidate[] = [];
  for (const c of candidates) {
    const match =
      (c.phone ? byPhone.get(c.phone) : undefined) ??
      (c.lid ? byLid.get(c.lid) ?? byPhone.get(c.lid) : undefined);
    if (!match) {
      toCreate.push(c);
      continue;
    }
    const data: { customerName?: string; whatsappLid?: string } = {};
    if (c.name && isPlaceholderName(match.customerName)) data.customerName = c.name;
    if (c.lid && !match.whatsappLid) data.whatsappLid = c.lid;
    if (Object.keys(data).length === 0) {
      skipped++;
      continue;
    }
    await prisma.contact.update({ where: { id: match.id }, data });
    updated++;
  }

  let created = 0;
  if (toCreate.length > 0) {
    const now = new Date();
    const res = await prisma.contact.createMany({
      data: toCreate.map((c) => ({
        userId,
        phoneNumber: c.phone ?? c.lid!,
        whatsappLid: c.lid,
        customerName: c.name ?? placeholderName(c),
        leadStatus: "Cold",
        leadStage: "NEW_LEAD",
        leadTemperature: "COLD",
        handlingStatus: "AI_HANDLED",
        lastInteractionAt: c.lastAt ?? now,
      })),
      skipDuplicates: true,
    });
    created = res.count;
  }

  return { scanned: chats.length, created, updated, skipped, unresolvedLids, truncated };
}
