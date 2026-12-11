import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";
import { getPlatformSettings } from "@/lib/platform-settings";
import { isMissingTableError } from "@/lib/db-errors";
import { isAdmin, checkUserAccess } from "@/lib/roles";
import type { User } from "@supabase/supabase-js";

export { isAdmin, checkUserAccess };

export const DEFAULT_FALLBACK_USER_ID = "2dddb6d7-eb94-4056-9fe3-e13dca2f4e71";

export async function getAuthenticatedUser() {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return null;
    }

    return user;
  } catch (err) {
    console.warn("[Auth Server] Error fetching auth user:", err);
    return null;
  }
}

/**
 * Returns the tenant profile, or null when it does not exist. Also returns null
 * when the user_profiles table does not exist yet (migration not applied), so
 * callers such as the bot pipeline keep working during the deploy window.
 */
// Kolom inti saja: kolom fitur (mis. handoff_notify_phone) dibaca terpisah, supaya deploy sebelum
// migrasi kolom itu tidak mematikan login dan bot (Prisma P2022).
const USER_PROFILE_CORE_SELECT = {
  userId: true,
  businessName: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const;

export async function getUserProfile(userId: string) {
  try {
    return await prisma.userProfile.findUnique({ where: { userId }, select: USER_PROFILE_CORE_SELECT });
  } catch (err) {
    if (isMissingTableError(err)) {
      console.warn("[Auth Server] Tabel user_profiles belum ada; profil dianggap tidak ada.");
      return null;
    }
    throw err;
  }
}

/**
 * Require an admin for admin API Route handlers. Does NOT initialize tenant records.
 */
export async function requireAdmin(): Promise<
  { user: User; errorResponse: null } | { user: null; errorResponse: NextResponse }
> {
  const user = await getAuthenticatedUser();
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Unauthorized. Silakan login terlebih dahulu." },
        { status: 401 }
      ),
    };
  }
  if (!isAdmin(user)) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: "Forbidden." }, { status: 403 }),
    };
  }
  return { user, errorResponse: null };
}

/**
 * Require an authenticated tenant user for API Route handlers.
 * Returns either { user, errorResponse: null } or { user: null, errorResponse: NextResponse }
 */
export async function requireAuthUser() {
  const user = await getAuthenticatedUser();
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Unauthorized. Silakan login terlebih dahulu." },
        { status: 401 }
      ),
    };
  }

  const profile = await getUserProfile(user.id);
  const access = checkUserAccess(user, profile);
  if (access === "admin") {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Akun admin tidak memakai fitur user." },
        { status: 403 }
      ),
    };
  }
  if (access === "inactive") {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Akun dinonaktifkan. Hubungi admin." },
        { status: 403 }
      ),
    };
  }

  // Ensure this user has basic records initialized
  await ensureUserInitialized(user.id, user.email);

  return { user, errorResponse: null };
}

/**
 * Initializes default session and AI config for a user if they don't already exist.
 */
export async function ensureUserInitialized(
  userId: string,
  email?: string,
  businessName?: string
) {
  try {
    // 0. Ensure a UserProfile exists (existing profile is left untouched)
    await prisma.userProfile.upsert({
      where: { userId },
      update: {},
      create: {
        userId,
        businessName: businessName || (email ? email.split("@")[0] : "Bisnis"),
        isActive: true,
      },
    });

    // 1. Check & initialize dedicated WaSession for this user
    const existingSession = await prisma.waSession.findUnique({
      where: { userId },
    });

    if (!existingSession) {
      const sessionSlug = `usr_${userId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12)}`;
      const cleanName = email ? email.split("@")[0] : "Bot";

      await prisma.waSession.create({
        data: {
          id: sessionSlug,
          userId,
          sessionName: `WA Bot (${cleanName})`,
          status: "SCAN_QR",
        },
      });
      console.log(`[Multi-Tenancy] Initialized WaSession '${sessionSlug}' for user ${userId}`);
    }

    // 2. Check & initialize dedicated AiConfiguration for this user
    const existingAi = await prisma.aiConfiguration.findUnique({
      where: { userId },
    });

    if (!existingAi) {
      const { defaultSystemPrompt } = await getPlatformSettings();
      await prisma.aiConfiguration.create({
        data: { userId, systemPrompt: defaultSystemPrompt },
      });
      console.log(`[Multi-Tenancy] Initialized AiConfiguration for user ${userId}`);
    }
  } catch (err: any) {
    console.warn(`[Multi-Tenancy] ensureUserInitialized notice for ${userId}:`, err.message);
  }
}
