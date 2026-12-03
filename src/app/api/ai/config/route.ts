import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser } from "@/lib/auth-server";
import { getPlatformSettings } from "@/lib/platform-settings";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const [config, settings] = await Promise.all([
      prisma.aiConfiguration.findUnique({ where: { userId: user!.id } }),
      getPlatformSettings(),
    ]);

    return NextResponse.json({
      systemPrompt: config?.systemPrompt || settings.defaultSystemPrompt,
      aiReady: Boolean(settings.aiApiKey && settings.aiApiKey.trim()),
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const systemPrompt = typeof body.systemPrompt === "string" ? body.systemPrompt : "";

    // Provider/key/model/temperature/maxTokens dikelola admin (platform settings); field lain diabaikan.
    await prisma.aiConfiguration.upsert({
      where: { userId: user!.id },
      update: { systemPrompt },
      create: { userId: user!.id, systemPrompt },
    });

    return NextResponse.json({ success: true, systemPrompt });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
