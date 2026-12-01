import { NextResponse, type NextRequest } from "next/server";
import { redirectForPath } from "./lib/redirect";
export async function proxy(request: NextRequest) {
  const rule = await redirectForPath(request.nextUrl.pathname);
  if (!rule) return NextResponse.next();
  return NextResponse.redirect(new URL(rule.to, request.url), Number(rule.statusCode) as 301 | 302);
}
export const config = { matcher: ["/((?!api|_next|favicon.ico).*)"] };
