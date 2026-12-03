import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-server";
import {
  AdminUserError,
  setTenantActive,
  resetTenantPassword,
  updateTenantBusinessName,
  deleteTenantUser,
} from "@/lib/admin-users";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type Ctx = { params: Promise<{ id: string }> };

function toErrorResponse(error: unknown) {
  if (error instanceof AdminUserError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("[admin-users] unexpected error:", error);
  return NextResponse.json({ error: "Terjadi kesalahan pada server." }, { status: 500 });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const { errorResponse } = await requireAdmin();
  if (errorResponse) return errorResponse;
  try {
    const { id } = await params;
    const body = await req.json().catch(() => null);
    const hasBusinessName = body && typeof body.businessName === "string";
    const hasPassword = body && typeof body.password === "string";
    const hasActive = body && typeof body.isActive === "boolean";
    if (!hasBusinessName && !hasPassword && !hasActive) {
      return NextResponse.json({ error: "Tidak ada perubahan yang dikirim." }, { status: 400 });
    }
    if (hasBusinessName) await updateTenantBusinessName(id, body.businessName);
    if (hasPassword) await resetTenantPassword(id, body.password);
    if (hasActive) await setTenantActive(id, body.isActive);
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const { errorResponse } = await requireAdmin();
  if (errorResponse) return errorResponse;
  try {
    const { id } = await params;
    const body = await req.json().catch(() => null);
    await deleteTenantUser(id, typeof body?.confirmEmail === "string" ? body.confirmEmail : "");
    return NextResponse.json({ success: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
