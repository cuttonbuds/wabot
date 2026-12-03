// Pure role/access helpers. Must not import Prisma or Supabase server code:
// the Next.js proxy imports this file.

export type RoleUser = { app_metadata?: Record<string, unknown> } | null;

export function isAdmin(user: RoleUser): boolean {
  return user?.app_metadata?.role === "admin";
}

/**
 * Access check for the logged-in (dashboard / API) paths. A non-admin without a
 * profile is NOT a tenant (e.g. someone who signed up while Supabase sign-ups
 * were left enabled) and is treated as inactive: tenants are only created by an
 * admin (createTenantUser) or the migration, both of which write the profile.
 *
 * The bot pipeline, cron and webhook sync deliberately do not use this: there a
 * missing profile only means "not explicitly deactivated".
 */
export function checkUserAccess(
  user: RoleUser,
  profile: { isActive: boolean } | null
): "ok" | "admin" | "inactive" {
  if (isAdmin(user)) return "admin";
  if (!profile || !profile.isActive) return "inactive";
  return "ok";
}
