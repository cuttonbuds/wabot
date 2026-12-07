import { prisma } from "@/lib/prisma";
import { getPlatformSettings } from "@/lib/platform-settings";
import { validateTemplate } from "./spintax";
import { BlastError } from "./types";

export type CopyTone = "santai" | "profesional" | "semangat";
export type CopyRequest = { product: string; goal: string; tone: CopyTone; includeSpin: boolean };

const KB_LIMIT = 6000;
const TONE_LABEL: Record<CopyTone, string> = {
  santai: "santai dan akrab",
  profesional: "profesional dan sopan",
  semangat: "penuh semangat dan persuasif",
};

function buildSystemPrompt(kb: string, includeSpin: boolean): string {
  return [
    "Kamu copywriter WhatsApp untuk bisnis di Indonesia. Tulis SATU pesan promo untuk dikirim massal.",
    "Aturan:",
    "- Bahasa Indonesia, maksimal 600 karakter.",
    "- Sapa penerima memakai placeholder {{nama}} persis seperti itu.",
    "- Akhiri dengan ajakan bertindak yang jelas.",
    "- Hanya gunakan fakta (harga, nama program, link) yang ada di KNOWLEDGE BASE. Jangan mengarang.",
    "- Format WhatsApp: *tebal* seperlunya, boleh 1-2 emoji, tanpa markdown lain.",
    includeSpin
      ? "- Gunakan spin text {opsi1|opsi2|opsi3} pada sapaan dan 2-4 frasa lain agar tiap penerima mendapat variasi berbeda. Setiap { harus ditutup }."
      : "- Jangan gunakan kurung kurawal selain {{nama}}.",
    "- Keluarkan HANYA isi pesan, tanpa penjelasan, tanpa tanda kutip pembungkus.",
    "",
    "KNOWLEDGE BASE:",
    kb || "(kosong)",
  ].join("\n");
}

function cleanOutput(raw: string): string {
  let s = raw.trim();
  const fence = /^```[a-zA-Z]*\s*\n?([\s\S]*?)\n?```$/.exec(s);
  if (fence) s = fence[1].trim();
  return s;
}

export async function generateBlastCopy(userId: string, req: CopyRequest): Promise<{ message: string }> {
  const product = (req.product ?? "").trim();
  if (!product) throw new BlastError(400, "Isi produk atau promo yang ingin ditawarkan.");
  if (product.length > 1000) throw new BlastError(400, "Deskripsi produk maksimal 1.000 karakter.");

  const settings = await getPlatformSettings();
  if (!settings.aiApiKey || settings.aiApiKey.trim().length < 6) {
    throw new BlastError(400, "AI belum dikonfigurasi admin.");
  }

  const docs = await prisma.knowledgeDocument.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { title: true, category: true, content: true },
  });
  const kb = docs
    .map((d) => `### [${d.category}] ${d.title}\n${d.content}`)
    .join("\n\n")
    .slice(0, KB_LIMIT);

  const tone = TONE_LABEL[req.tone] ?? TONE_LABEL.santai;
  const userPrompt = `Produk/promo: ${product}\nTujuan pesan: ${(req.goal ?? "").trim() || "pembaca membalas pesan ini"}\nGaya bahasa: ${tone}`;
  const url = `${settings.aiProviderBaseUrl.replace(/\/+$/, "")}/chat/completions`;

  for (let attempt = 0; attempt < 2; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.aiApiKey}` },
        body: JSON.stringify({
          model: settings.aiModelName,
          temperature: 0.8,
          max_tokens: 700,
          messages: [
            { role: "system", content: buildSystemPrompt(kb, req.includeSpin) },
            { role: "user", content: userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(45000),
      });
    } catch (err) {
      throw new BlastError(502, `Gagal menghubungi AI: ${err instanceof Error ? err.message : "jaringan"}`);
    }
    if (!res.ok) throw new BlastError(502, `Gagal menghubungi AI: ${res.status}`);

    const data = await res.json().catch(() => null);
    const message = cleanOutput(String(data?.choices?.[0]?.message?.content ?? ""));
    if (message && validateTemplate(message).ok) return { message };
  }
  throw new BlastError(502, "AI menghasilkan format spin yang tidak valid, coba lagi.");
}
