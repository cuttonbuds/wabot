import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/auth-server";
import { createCampaign, listCampaigns, type CampaignInput } from "@/lib/blast/campaigns";
import { blastErrorResponse } from "@/lib/blast/http";
import { BlastError } from "@/lib/blast/types";

export const dynamic = "force-dynamic";

/** GET /api/blast/campaigns → { campaigns } */
export async function GET() {
  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;
  try {
    return NextResponse.json({ campaigns: await listCampaigns(user!.id) });
  } catch (err) {
    return blastErrorResponse(err, "Blast campaigns GET");
  }
}

/**
 * POST /api/blast/campaigns (multipart/form-data)
 *   payload: JSON CampaignInput without image
 *   image:   optional File
 */
export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;
  try {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new BlastError(400, "Format permintaan tidak valid.");
    }

    let payload: Omit<CampaignInput, "image">;
    try {
      payload = JSON.parse(String(form.get("payload") ?? ""));
    } catch {
      throw new BlastError(400, "Data kampanye tidak valid.");
    }

    const file = form.get("image");
    let image: CampaignInput["image"] = null;
    if (file && typeof file !== "string" && file.size > 0) {
      image = {
        mimetype: file.type,
        filename: file.name || "gambar",
        bytes: Buffer.from(await file.arrayBuffer()),
      };
    }

    const { id } = await createCampaign(user!.id, { ...payload, image });
    return NextResponse.json({ success: true, id }, { status: 201 });
  } catch (err) {
    return blastErrorResponse(err, "Blast campaigns POST");
  }
}
