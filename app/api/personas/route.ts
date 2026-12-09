import { NextRequest, NextResponse } from "next/server";
import { CURATED_PERSONA_PACKS } from "@/app/masks/marketplace";
import { sanitizePersonaPayload } from "@/app/lib/persona-sanitizer";
import { requireServerAuth } from "../require-auth";
import { PayloadTooLargeError, safeFetch } from "../safe-fetch";

const MAX_PERSONA_PACK_BYTES = 256 * 1024; // 256 KB hard cap

export async function GET(req: NextRequest) {
  const authErr = requireServerAuth(req);
  if (authErr) return authErr;

  const remoteUrl = req.nextUrl.searchParams.get("url")?.trim();
  if (!remoteUrl) {
    return NextResponse.json({ packs: CURATED_PERSONA_PACKS, warnings: [] });
  }

  try {
    const res = await safeFetch(remoteUrl, {
      headers: { Accept: "application/json" },
      timeoutMs: 10000,
      maxBytes: MAX_PERSONA_PACK_BYTES,
      maxRedirects: 2,
    });
    if (res.status < 200 || res.status >= 300) {
      return NextResponse.json(
        { error: `Remote server responded with ${res.status}` },
        { status: 502 },
      );
    }

    const rawText = new TextDecoder().decode(res.bytes);
    const json = JSON.parse(rawText);
    const { packs, warnings } = sanitizePersonaPayload(json);
    if (packs.length === 0) {
      return NextResponse.json(
        { error: "No valid personas found in remote JSON" },
        { status: 422 },
      );
    }
    return NextResponse.json({ packs, warnings });
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return NextResponse.json({ error: err.message }, { status: 413 });
    }
    const msg =
      err instanceof Error ? err.message : "Failed to load remote pack";
    const status = /blocked|private|loopback|invalid|credentials/i.test(msg)
      ? 403
      : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}

export async function POST(req: NextRequest) {
  const authErr = requireServerAuth(req);
  if (authErr) return authErr;

  try {
    const raw = await req.text();
    if (raw.length > MAX_PERSONA_PACK_BYTES) {
      return NextResponse.json(
        { error: "Persona pack payload too large" },
        { status: 413 },
      );
    }
    const payload = JSON.parse(raw);
    const { packs, warnings } = sanitizePersonaPayload(payload);
    if (packs.length === 0) {
      return NextResponse.json(
        { error: "Invalid persona pack JSON" },
        { status: 400 },
      );
    }
    return NextResponse.json({ packs, warnings });
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
}
