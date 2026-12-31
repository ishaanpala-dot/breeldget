import { type NextRequest, NextResponse } from "next/server";
import { getRefusalReason } from "@/server/requestGuard";

/**
 * Runs before every page and API route, so new routes are protected by default.
 * Uploads are the one exception: Next.js keeps only the first 10 MB of a request body that
 * passes through here, so the upload route does this check itself.
 */
export function proxy(request: NextRequest) {
  const reason = getRefusalReason(request);
  if (reason) {
    return NextResponse.json({ error: { code: "forbidden", message: reason } }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|_next/webpack-hmr|api/projects/[^/]+/assets/upload$).*)",
  ],
};
