import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth-server";
import { importWhatsAppChats, WhatsAppImportError } from "@/lib/whatsapp-import";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * POST /api/contacts/import-whatsapp
 * Imports the user's personal WhatsApp chats (from the WAHA NOWEB store) into Leads CRM.
 */
export async function POST() {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const session = await prisma.waSession.findUnique({ where: { userId: user!.id } });
    if (!session) {
      return NextResponse.json(
        { error: "Hubungkan WhatsApp Anda dulu di menu WhatsApp sebelum import kontak." },
        { status: 400 },
      );
    }

    const result = await importWhatsAppChats(user!.id, session.id);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    if (error instanceof WhatsAppImportError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error("Error in /api/contacts/import-whatsapp:", error);
    return NextResponse.json(
      { error: (error instanceof Error && error.message) || "Gagal import kontak dari WhatsApp." },
      { status: 500 },
    );
  }
}
