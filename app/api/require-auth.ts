import { NextRequest, NextResponse } from "next/server";
import md5 from "spark-md5";
import { ACCESS_CODE_PREFIX } from "../constant";
import { getServerSideConfig } from "../config/server";

export function extractAccessCode(req: NextRequest): string {
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader
    .trim()
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (token.startsWith(ACCESS_CODE_PREFIX)) {
    return token.slice(ACCESS_CODE_PREFIX.length).trim();
  }
  const explicit = req.headers.get("x-access-code")?.trim();
  return explicit ?? "";
}

export function requireServerAuth(req: NextRequest): NextResponse | null {
  const serverConfig = getServerSideConfig();
  if (!serverConfig.needCode) {
    return null;
  }

  // Always fail closed if access control is enabled without any configured CODE
  if (serverConfig.codes.size === 0) {
    return NextResponse.json(
      {
        error: true,
        msg: "Server access control is enabled, but CODE is not configured.",
      },
      { status: 401 },
    );
  }

  const code = extractAccessCode(req);
  if (!code) {
    return NextResponse.json(
      { error: true, msg: "Unauthorized: access code required." },
      { status: 401 },
    );
  }

  const hashed = md5.hash(code).trim();
  if (!serverConfig.codes.has(hashed)) {
    return NextResponse.json(
      { error: true, msg: "Unauthorized: invalid access code." },
      { status: 401 },
    );
  }

  return null;
}
