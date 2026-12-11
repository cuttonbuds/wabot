// Pure redirect decision for the Next.js proxy. No framework/DB imports.

export type RouteAccessInput = {
  pathname: string;
  isAuthenticated: boolean;
  isAdmin: boolean;
};

const matchesSegment = (pathname: string, base: string) =>
  pathname === base || pathname.startsWith(base + "/");

export function getRouteRedirect({
  pathname,
  isAuthenticated,
  isAdmin,
}: RouteAccessInput): string | null {
  if (matchesSegment(pathname, "/api")) return null;

  const isAuthPage =
    matchesSegment(pathname, "/login") || matchesSegment(pathname, "/auth");
  const isAdminRoute = matchesSegment(pathname, "/admin");
  const home = isAdmin ? "/admin" : "/";

  if (!isAuthenticated) return isAuthPage ? null : "/login";
  if (isAuthPage) return home;
  if (isAdmin && !isAdminRoute) return "/admin";
  if (!isAdmin && isAdminRoute) return "/";
  return null;
}

/** Halaman tujuan yang dibawa ke /login (?next=), agar link dari notifikasi tetap terbuka setelah login. */
export function buildLoginNext(pathname: string, search: string): string | null {
  if (pathname === "/" && !search) return null;
  return `${pathname}${search}`;
}

/** Hanya path internal; URL eksternal atau protocol-relative jatuh ke beranda (cegah open redirect). */
export function safeNextPath(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}
