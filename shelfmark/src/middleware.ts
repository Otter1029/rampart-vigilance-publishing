// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
import { NextResponse, type NextRequest } from "next/server";
import { corsHeaders } from "@/lib/api-cors";

export function middleware(request: NextRequest) {
  if (!request.nextUrl.pathname.startsWith("/api/v1/")) return NextResponse.next();
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);
  if (request.method === "OPTIONS") {
    return new NextResponse(null, { status: origin && Object.keys(headers).length === 0 ? 403 : 204, headers });
  }
  const response = NextResponse.next();
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}

export const config = { matcher: ["/api/v1/:path*"] };
// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
