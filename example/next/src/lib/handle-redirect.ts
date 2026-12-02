import { type NextRequest, NextResponse } from "next/server";

type RedirectTarget = { to: string; statusCode: string };
type RedirectLookup = (from: string) => Promise<RedirectTarget | undefined>;

function normalizeRequestPath(pathname: string): string {
  const collapsed = pathname.replace(/\/{2,}/g, "/");
  return collapsed.length > 1 && collapsed.endsWith("/") ? collapsed.slice(0, -1) : collapsed;
}

export async function handleRedirectRequest(request: NextRequest, lookup: RedirectLookup) {
  if (request.method !== "GET" && request.method !== "HEAD") return NextResponse.next();

  const from = normalizeRequestPath(request.nextUrl.pathname) + request.nextUrl.search;
  const rule = await lookup(from);
  if (!rule) return NextResponse.next();

  return NextResponse.redirect(new URL(rule.to, request.url), Number(rule.statusCode) as 301 | 302);
}
