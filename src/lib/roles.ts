// Pure role/access helpers. Must not import Prisma or Supabase server code:
// the Next.js proxy imports this file.

export type RoleUser = { app_metadata?: Record<string, unknown> } | null;

export function isAdmin(user: RoleUser): boolean {
  return user?.app_metadata?.role === "admin";
}

export function checkUserAccess(
  user: RoleUser,
  profile: { isActive: boolean } | null
): "ok" | "admin" | "inactive" {
  if (isAdmin(user)) return "admin";
  if (profile && !profile.isActive) return "inactive";
  return "ok";
}
