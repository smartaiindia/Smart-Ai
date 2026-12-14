import { NextResponse, type NextRequest } from "next/server";

const API_ROUTES = new Set([
  "/api/assist",
  "/api/health",
  "/api/live-token",
  "/api/memory",
  "/api/session",
]);
const API_METHODS: Record<string, Set<string>> = {
  "/api/assist": new Set(["POST"]),
  "/api/health": new Set(["GET"]),
  "/api/live-token": new Set(["POST"]),
  "/api/memory": new Set(["GET", "POST"]),
  "/api/session": new Set(["GET", "POST"]),
};

export function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname.replace(/\/+$/, "") || "/";
  if (!API_ROUTES.has(path)) {
    return NextResponse.json({ status: "error", error: "API route not found." }, {
      status: 404,
      headers: { "cache-control": "no-store" },
    });
  }
  if (!API_METHODS[path]?.has(request.method)) {
    return NextResponse.json({ status: "error", error: "Method not allowed." }, {
      status: 405,
      headers: { allow: [...(API_METHODS[path] ?? [])].join(", "), "cache-control": "no-store" },
    });
  }
  return NextResponse.next();
}

export const config = { matcher: ["/api", "/api/:path*"] };
