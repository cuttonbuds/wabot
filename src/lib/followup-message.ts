import { validateAndCleanCustomerName } from "@/lib/ai-agent";
import { cleanBusinessName } from "@/lib/business-name";

export { cleanBusinessName };

export interface FollowUpRuleInput {
  ruleName: string;
  aiPromptInstruction?: string | null;
  targetLeadStatus: string;
}

export interface FollowUpTargetInput {
  customerName?: string | null;
  schoolOrigin?: string | null;
  targetCampusMajor?: string | null;
  primaryGoal?: string | null;
  primaryProblem?: string | null;
  leadStage?: string | null;
}

/**
 * Builds the automatic follow-up text a tenant's bot sends to one of its contacts.
 * Names the tenant's own business (UserProfile.businessName); without one it speaks
 * as "kami" and names no business at all.
 */
export function buildFollowUpMessage(
  rule: FollowUpRuleInput,
  target: FollowUpTargetInput,
  businessName?: string | null
): string {
  const business = cleanBusinessName(businessName);
  const cleanName = validateAndCleanCustomerName(target.customerName);
  const greeting = cleanName ? `Halo Kak ${cleanName}! ✨` : "Halo Kak! ✨";
  // Free-text need/interest the AI saved for this contact (e.g. "paket katering 100 porsi").
  const interest = (target.targetCampusMajor || "").trim();
  const about = interest ? ` soal ${interest}` : "";
  const atBusiness = business ? ` di ${business}` : "";

  const instruction = (rule.aiPromptInstruction || "").trim();

  if (instruction) {
    return `${greeting}

Semoga kabarnya selalu sehat ya!

${instruction}

Jika ada pertanyaan${about} atau butuh informasi lebih lanjut seputar layanan kami${atBusiness}, langsung kabari kami di sini ya 😊`;
  }

  if (rule.targetLeadStatus === "Hot" || target.leadStage === "HOT_LEAD" || target.leadStage === "OFFER") {
    return `${greeting}

Informasi yang sempat Kakak tanyakan${about}${atBusiness} masih kami simpan untuk Kakak.

Kira-kira apakah ada hal yang masih ingin Kakak diskusikan dengan tim kami? 😊`;
  }

  if (rule.targetLeadStatus === "Pending_Payment" || target.leadStage === "PAYMENT_PENDING") {
    return `${greeting}

Kami mau konfirmasi kembali terkait pendaftaran atau pemesanan Kakak${atBusiness}${about}. Apakah ada kendala pada rincian pembayaran atau formulirnya?

Boleh kabari kami jika butuh bantuan atau ingin dibuatkan invoice/jadwal baru ya! 😊`;
  }

  return `${greeting}

Gimana kabarnya hari ini? ${interest ? `Kakak sempat tertarik soal ${interest}, apakah` : "Apakah"} masih ada yang bisa kami bantu?

Kalau Kakak mau konsultasi atau tanya seputar layanan kami${atBusiness}, boleh banget langsung balas chat ini ya! 😊`;
}
