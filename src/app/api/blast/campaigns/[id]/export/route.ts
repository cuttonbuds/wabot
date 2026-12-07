import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/auth-server";
import { buildCampaignCsv, getCampaignRecipientsForExport } from "@/lib/blast/campaigns";
import { blastErrorResponse, parseId } from "@/lib/blast/http";

export const dynamic = "force-dynamic";

/** GET /api/blast/campaigns/[id]/export → CSV per recipient */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ error: "ID tidak valid" }, { status: 400 });
  try {
    const rows = await getCampaignRecipientsForExport(user!.id, id);
    if (!rows) return NextResponse.json({ error: "Kampanye tidak ditemukan" }, { status: 404 });
    return new NextResponse(buildCampaignCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="blast-${id}.csv"`,
      },
    });
  } catch (err) {
    return blastErrorResponse(err, "Blast campaign export");
  }
}
