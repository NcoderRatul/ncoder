import { NextRequest, NextResponse } from "next/server";

function isPrivateOrBlockedHost(hostname: string): boolean {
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
  // Block private IPv4 ranges and link-local metadata endpoints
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

function htmlToReadableText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";

  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<\/(p|div|li|h[1-6]|tr|br)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { title, text: cleaned };
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rawUrl = typeof body?.url === "string" ? body.url.trim() : "";
    const maxChars = Math.min(
      Math.max(Number(body?.maxChars) || 12000, 500),
      50000,
    );

    if (!rawUrl) {
      return NextResponse.json(
        { error: "Missing required 'url' field." },
        { status: 400 },
      );
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return NextResponse.json({ error: "Invalid URL." }, { status: 400 });
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return NextResponse.json(
        { error: "Only http and https URLs are allowed." },
        { status: 400 },
      );
    }

    if (isPrivateOrBlockedHost(parsed.hostname)) {
      return NextResponse.json(
        { error: "Access to private or local network hosts is blocked." },
        { status: 403 },
      );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(parsed.toString(), {
        headers: {
          "User-Agent": "NcoDer-Toolkit/1.0",
          Accept: "text/html,application/json,text/plain;q=0.9,*/*;q=0.8",
        },
        signal: controller.signal,
      });

      const contentType = res.headers.get("content-type") || "";
      const rawText = await res.text();

      let title = "";
      let text = rawText;
      if (contentType.includes("text/html")) {
        const extracted = htmlToReadableText(rawText);
        title = extracted.title;
        text = extracted.text;
      } else if (contentType.includes("application/json")) {
        try {
          text = JSON.stringify(JSON.parse(rawText), null, 2);
        } catch {
          text = rawText;
        }
      }

      const truncated = text.length > maxChars;
      return NextResponse.json({
        url: res.url || parsed.toString(),
        status: res.status,
        contentType,
        title,
        truncated,
        text: truncated ? text.slice(0, maxChars) + "\n...[truncated]" : text,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch URL." },
      { status: 500 },
    );
  }
}
