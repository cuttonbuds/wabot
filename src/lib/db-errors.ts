// Pure helpers for classifying database errors (no Prisma import needed).

/**
 * True when the error means a table does not exist yet: Prisma's P2021
 * (PrismaClientKnownRequestError) or a raw Postgres "relation ... does not exist".
 * Used to keep the app running while the admin-split migration has not been applied.
 */
export function isMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const { code, message } = err as { code?: unknown; message?: unknown };
  if (code === "P2021") return true;
  return typeof message === "string" && /relation\s+"?[\w.]+"?\s+does not exist/i.test(message);
}
