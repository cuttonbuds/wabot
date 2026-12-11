import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth-server";
import { gatewaySendText } from "@/lib/gateway";
import { HANDOFF_TEST_MESSAGE, validateNotifyPhone } from "@/lib/handoff-notify";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Nomor WA pribadi user yang dikabari saat AI menyerahkan chat ke manusia.
export async function GET() {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const profile = await prisma.userProfile.findUnique({ where: { userId: user!.id } });
    return NextResponse.json({ handoffNotifyPhone: profile?.handoffNotifyPhone ?? null });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Body permintaan tidak valid." }, { status: 400 });
    }

    const result = validateNotifyPhone(body?.handoffNotifyPhone);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    await prisma.userProfile.update({
      where: { userId: user!.id },
      data: { handoffNotifyPhone: result.phone },
    });
    return NextResponse.json({ success: true, handoffNotifyPhone: result.phone });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

// Kirim pesan tes ke nomor yang tersimpan.
export async function POST() {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const profile = await prisma.userProfile.findUnique({ where: { userId: user!.id } });
    const phone = profile?.handoffNotifyPhone;
    if (!phone) {
      return NextResponse.json({ error: "Simpan nomor notifikasi dulu." }, { status: 400 });
    }

    const session = await prisma.waSession.findUnique({ where: { userId: user!.id } });
    if (!session) {
      return NextResponse.json({ error: "Hubungkan WhatsApp dulu di menu Gateway." }, { status: 400 });
    }

    const result = await gatewaySendText(phone, HANDOFF_TEST_MESSAGE, {
      userId: user!.id,
      sessionId: session.id,
    });
    if (!result?.success) {
      return NextResponse.json(
        { error: `Gagal mengirim pesan tes: ${result?.error || "gateway tidak merespons"}` },
        { status: 502 },
      );
    }
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
