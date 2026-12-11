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
  const goalTarget = target.targetCampusMajor || target.primaryGoal || "kampus & jurusan impian";
  const school = target.schoolOrigin ? ` dari ${target.schoolOrigin}` : "";
  const atBusiness = business ? ` di ${business}` : "";

  const instruction = (rule.aiPromptInstruction || "").trim();

  if (instruction) {
    return `${greeting}

Semoga kabarnya selalu sehat dan tetap semangat ya${school}!

${instruction}

Kira-kira gimana progres persiapan menuju ${goalTarget}? Jika ada kendala atau butuh informasi lebih lanjut seputar program kami${atBusiness}, langsung kabari kami di sini ya 😊`;
  }

  if (rule.targetLeadStatus === "Hot" || target.leadStage === "HOT_LEAD" || target.leadStage === "OFFER") {
    return `${greeting}

Gimana persiapannya menuju ${goalTarget}? Informasi program yang sempat Kakak tanyakan${atBusiness} masih kami simpan untuk Kakak.

Kira-kira apakah ada hal yang masih ingin Kakak diskusikan dengan tim kami? 😊`;
  }

  if (rule.targetLeadStatus === "Pending_Payment" || target.leadStage === "PAYMENT_PENDING") {
    return `${greeting}

Kami mau konfirmasi kembali terkait pendaftaran Kakak${atBusiness} untuk ${goalTarget}. Apakah ada kendala pada rincian pembayaran atau formulirnya?

Boleh kabari kami jika butuh bantuan atau ingin dibuatkan invoice/jadwal baru ya! 😊`;
  }

  return `${greeting}

Gimana kabarnya hari ini? Kami mau tanya, untuk persiapan menuju ${goalTarget} apakah sudah ada rencana yang terstruktur?

Kalau Kakak mau konsultasi atau tanya seputar program kami${atBusiness}, boleh banget langsung balas chat ini ya! 😊`;
}
