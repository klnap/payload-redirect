import type { NextRequest } from "next/server";
import { handleRedirectRequest } from "./lib/handle-redirect";
import { redirectForPath } from "./lib/redirect";

export async function proxy(request: NextRequest) {
  return handleRedirectRequest(request, redirectForPath);
}
export const config = { matcher: ["/((?!api|_next|favicon.ico).*)"] };
