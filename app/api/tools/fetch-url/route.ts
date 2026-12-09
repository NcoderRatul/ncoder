import { NextRequest, NextResponse } from "next/server";
import { requireServerAuth } from "../../require-auth";
import { PayloadTooLargeError, safeFetch } from "../../safe-fetch";

const MAX_FETCH_RESPONSE_BYTES = 512 * 1024; // 512 KB hard cap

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
  const authErr = requireServerAuth(req);
  if (authErr) return authErr;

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

    const res = await safeFetch(rawUrl, {
      headers: {
        "User-Agent": "NcoDer-Toolkit/1.0",
        Accept: "text/html,application/json,text/plain;q=0.9,*/*;q=0.8",
      },
      timeoutMs: 12000,
      maxBytes: MAX_FETCH_RESPONSE_BYTES,
      maxRedirects: 3,
    });

    const contentType = res.headers.get("content-type") || "";
    const rawText = new TextDecoder().decode(res.bytes);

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
      url: res.url,
      status: res.status,
      contentType,
      title,
      truncated,
      text: truncated ? text.slice(0, maxChars) + "\n...[truncated]" : text,
    });
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return NextResponse.json({ error: err.message }, { status: 413 });
    }
    const msg = err instanceof Error ? err.message : "Failed to fetch URL.";
    const status = /blocked|private|loopback|invalid|credentials/i.test(msg)
      ? 403
      : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
