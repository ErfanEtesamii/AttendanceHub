import { NextRequest, NextResponse } from "next/server";

const protectedPrefixes = ["/dashboard", "/c/", "/platform"];

export function proxy(request: NextRequest) {
  const isProtected = protectedPrefixes.some((prefix) => request.nextUrl.pathname.startsWith(prefix));
  const hasAccess = Boolean(request.cookies.get("ah_access")?.value);
  if (isProtected && !hasAccess) {
    const recovery = Boolean(request.cookies.get("ah_session_hint")?.value);
    const url = new URL(recovery ? "/refresh-session" : "/login", request.url);
    url.searchParams.set("callbackUrl", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  if (["/login", "/register"].includes(request.nextUrl.pathname) && hasAccess) return NextResponse.redirect(new URL("/dashboard", request.url));
  return NextResponse.next();
}

export const config = { matcher: ["/dashboard/:path*", "/c/:path*", "/platform/:path*", "/login", "/register"] };
