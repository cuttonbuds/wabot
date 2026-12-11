import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isAdmin } from "@/lib/roles";
import { getRouteRedirect, buildLoginNext } from "@/lib/route-access";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.SUPABASE_URL ||
    "";
  const supabaseAnonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    "";

  // If Supabase URL or Anon Key is missing or default placeholder, bypass gracefully
  const isConfigured =
    supabaseUrl.length > 0 &&
    supabaseAnonKey.length > 20 &&
    !supabaseUrl.includes("placeholder") &&
    !supabaseUrl.includes("your-project-id");

  if (!isConfigured) {
    return supabaseResponse;
  }

  try {
    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    });

    // Fetch authenticated user
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const target = getRouteRedirect({
      pathname: request.nextUrl.pathname,
      isAuthenticated: !!user,
      isAdmin: isAdmin(user),
    });
    if (target) {
      const url = request.nextUrl.clone();
      url.pathname = target;
      if (target === "/login") {
        const next = buildLoginNext(request.nextUrl.pathname, request.nextUrl.search);
        url.search = "";
        if (next) url.searchParams.set("next", next);
      }
      const redirect = NextResponse.redirect(url);
      supabaseResponse.cookies.getAll().forEach((cookie) => {
        redirect.cookies.set(cookie);
      });
      return redirect;
    }
  } catch (err) {
    console.warn("[Proxy] Supabase auth check error, bypassing:", err);
  }

  return supabaseResponse;
}
