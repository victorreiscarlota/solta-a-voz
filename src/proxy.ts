import { NextResponse, type NextRequest } from "next/server";
import { SESSION, validSession } from "@/lib/auth";
import { CLOUD } from "@/lib/cloud";

/** No site publicado, nada passa sem a senha e nada pode ser alterado. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!CLOUD || pathname === "/entrar") return NextResponse.next();
  if (!validSession(request.cookies.get(SESSION)?.value)) {
    if (pathname.startsWith("/api/")) return Response.json({ error: "Entre de novo com a senha." }, { status: 401 });
    return NextResponse.redirect(new URL("/entrar", request.url));
  }
  if (!["GET", "HEAD"].includes(request.method) || pathname === "/api/search") {
    return Response.json({ error: "Isso só dá para fazer no app instalado no seu computador, em localhost:3000." }, { status: 403 });
  }
  return NextResponse.next();
}

export const config = { matcher: "/((?!_next/static|icon|apple-icon|manifest).*)" };
