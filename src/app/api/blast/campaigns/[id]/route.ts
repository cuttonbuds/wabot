import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/auth-server";
import {
  applyCampaignAction,
  deleteCampaign,
  getCampaignDetail,
  type CampaignAction,
} from "@/lib/blast/campaigns";
import { blastErrorResponse, parseId } from "@/lib/blast/http";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/blast/campaigns/[id]?status=&page= */
export async function GET(req: NextRequest, { params }: Ctx) {
  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ error: "ID tidak valid" }, { status: 400 });
  try {
    const sp = req.nextUrl.searchParams;
    const detail = await getCampaignDetail(user!.id, id, {
      status: sp.get("status") || undefined,
      page: Number(sp.get("page")) || 1,
    });
    if (!detail) return NextResponse.json({ error: "Kampanye tidak ditemukan" }, { status: 404 });
    return NextResponse.json(detail);
  } catch (err) {
    return blastErrorResponse(err, "Blast campaign GET");
  }
}

/** PATCH /api/blast/campaigns/[id]  { action: "pause" | "resume" | "cancel" } */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ error: "ID tidak valid" }, { status: 400 });
  try {
    const body = await req.json().catch(() => ({}));
    await applyCampaignAction(user!.id, id, body?.action as CampaignAction);
    return NextResponse.json({ success: true });
  } catch (err) {
    return blastErrorResponse(err, "Blast campaign PATCH");
  }
}

/** DELETE /api/blast/campaigns/[id] (only COMPLETED/CANCELLED) */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ error: "ID tidak valid" }, { status: 400 });
  try {
    await deleteCampaign(user!.id, id);
    return NextResponse.json({ success: true });
  } catch (err) {
    return blastErrorResponse(err, "Blast campaign DELETE");
  }
}
