// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { NextResponse, type NextRequest } from "next/server";
import { corsHeaders } from "@/lib/api-cors";
import { mutationGuard } from "@/lib/request-guard";

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (!pathname.startsWith("/api/")) return NextResponse.next();
  const blocked = await mutationGuard(request);
  if (blocked) return blocked;
  if (!pathname.startsWith("/api/v1/") || pathname.startsWith("/api/v1/public/")) return NextResponse.next();
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);
  if (request.method === "OPTIONS") {
    return new NextResponse(null, { status: origin && Object.keys(headers).length === 0 ? 403 : 204, headers });
  }
  const response = NextResponse.next();
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}

export const config = { matcher: ["/api/:path*"] };
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
