import { NextResponse } from "next/server";
import { requireAuthUser } from "@/lib/auth-server";
import { getWahaCapabilities } from "@/lib/blast/capabilities";

export const dynamic = "force-dynamic";

/** GET /api/blast/capabilities → { imageSupported, tier, engine, reason } */
export async function GET() {
  const { errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;
  return NextResponse.json(await getWahaCapabilities());
}
