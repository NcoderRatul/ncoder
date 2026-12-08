import { NextRequest, NextResponse } from "next/server";
import { CURATED_PERSONA_PACKS, PersonaPack } from "@/app/masks/marketplace";

function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return false;
}

function normalizePersonaJson(payload: any): PersonaPack[] {
  if (Array.isArray(payload)) {
    // Either array of packs or array of personas
    if (payload.length > 0 && Array.isArray(payload[0]?.personas)) {
      return payload as PersonaPack[];
    }
    return [
      {
        id: `custom-pack-${Date.now()}`,
        name: "Imported Persona Pack",
        description: `${payload.length} imported personas`,
        author: "Community",
        version: "1.0.0",
        tags: ["custom"],
        personas: payload.filter((p) => p && typeof p.name === "string"),
      },
    ];
  }
  if (payload && Array.isArray(payload.personas)) {
    return [
      {
        id: payload.id || `custom-pack-${Date.now()}`,
        name: payload.name || "Remote Persona Pack",
        description: payload.description || "",
        author: payload.author || "Community",
        version: payload.version || "1.0.0",
        tags: Array.isArray(payload.tags) ? payload.tags : ["remote"],
        personas: payload.personas.filter(
          (p: any) => p && typeof p.name === "string",
        ),
      },
    ];
  }
  if (payload && typeof payload.name === "string") {
    return [
      {
        id: `single-persona-${Date.now()}`,
        name: payload.name,
        description: payload.description || "Single persona import",
        author: payload.author || "Community",
        version: "1.0.0",
        tags: Array.isArray(payload.tags) ? payload.tags : ["custom"],
        personas: [payload],
      },
    ];
  }
  return [];
}

export async function GET(req: NextRequest) {
  const remoteUrl = req.nextUrl.searchParams.get("url")?.trim();
  if (!remoteUrl) {
    return NextResponse.json({ packs: CURATED_PERSONA_PACKS });
  }

  let parsed: URL;
  try {
    parsed = new URL(remoteUrl);
  } catch {
    return NextResponse.json({ error: "Invalid pack URL" }, { status: 400 });
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return NextResponse.json(
      { error: "Only http and https URLs are supported" },
      { status: 400 },
    );
  }

  if (isBlockedHost(parsed.hostname)) {
    return NextResponse.json(
      { error: "Private or local URLs are not allowed" },
      { status: 403 },
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(parsed.toString(), {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      return NextResponse.json(
        { error: `Remote server responded with ${res.status}` },
        { status: 502 },
      );
    }
    const json = await res.json();
    const packs = normalizePersonaJson(json);
    if (packs.length === 0) {
      return NextResponse.json(
        { error: "No valid personas found in remote JSON" },
        { status: 422 },
      );
    }
    return NextResponse.json({ packs });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to load remote pack",
      },
      { status: 500 },
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(req: NextRequest) {
  try {
    const payload = await req.json();
    const packs = normalizePersonaJson(payload);
    if (packs.length === 0) {
      return NextResponse.json(
        { error: "Invalid persona pack JSON" },
        { status: 400 },
      );
    }
    return NextResponse.json({ packs });
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
}
