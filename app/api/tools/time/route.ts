import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const timeZone =
    req.nextUrl.searchParams.get("timeZone") ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    "UTC";
  const now = new Date();

  try {
    const formatted = new Intl.DateTimeFormat("en-US", {
      timeZone,
      dateStyle: "full",
      timeStyle: "long",
    }).format(now);

    return NextResponse.json({
      iso: now.toISOString(),
      unixMs: now.getTime(),
      timeZone,
      formatted,
    });
  } catch {
    return NextResponse.json(
      { error: `Invalid timeZone '${timeZone}'` },
      { status: 400 },
    );
  }
}
