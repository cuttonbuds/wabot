import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-server";
import { AdminUserError, listTenantUsers, createTenantUser } from "@/lib/admin-users";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function toErrorResponse(error: unknown) {
  if (error instanceof AdminUserError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error("[admin-users] unexpected error:", error);
  return NextResponse.json({ error: "Terjadi kesalahan pada server." }, { status: 500 });
}

export async function GET() {
  const { errorResponse } = await requireAdmin();
  if (errorResponse) return errorResponse;
  try {
    return NextResponse.json({ users: await listTenantUsers() });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireAdmin();
  if (errorResponse) return errorResponse;
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Body tidak valid." }, { status: 400 });
    }
    const user = await createTenantUser({
      email: String(body.email ?? ""),
      password: String(body.password ?? ""),
      businessName: String(body.businessName ?? ""),
    });
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    return toErrorResponse(error);
  }
}
