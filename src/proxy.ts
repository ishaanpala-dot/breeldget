import { type NextRequest, NextResponse } from "next/server";
import { getRefusalReason } from "@/server/requestGuard";

/** Runs before every page and API route, so new routes are protected by default. */
export function proxy(request: NextRequest) {
  const reason = getRefusalReason(request);
  if (reason) {
    return NextResponse.json({ error: { code: "forbidden", message: reason } }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|_next/webpack-hmr).*)"] };
