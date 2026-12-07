import { NextRequest, NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/auth-server";
import { generateBlastCopy, type CopyRequest } from "@/lib/blast/copywriter";
import { blastErrorResponse } from "@/lib/blast/http";

export const dynamic = "force-dynamic";

/** POST /api/blast/generate { product, goal, tone, includeSpin } → { message } */
export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;
  try {
    const body = (await req.json().catch(() => ({}))) as Partial<CopyRequest>;
    const result = await generateBlastCopy(user!.id, {
      product: String(body.product ?? ""),
      goal: String(body.goal ?? ""),
      tone: (body.tone as CopyRequest["tone"]) || "santai",
      includeSpin: body.includeSpin !== false,
    });
    return NextResponse.json(result);
  } catch (err) {
    return blastErrorResponse(err, "Blast generate");
  }
}
