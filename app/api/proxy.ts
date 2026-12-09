import { NextRequest, NextResponse } from "next/server";
import { getServerSideConfig } from "@/app/config/server";
import { requireServerAuth } from "./require-auth";
import { PayloadTooLargeError, safeFetch } from "./safe-fetch";
import { validatePublicHttpUrl } from "../lib/ssrf";

const MAX_PROXY_BODY_BYTES = 4 * 1024 * 1024; // 4 MB cap

export async function handle(
  req: NextRequest,
  { params }: { params: { path: string[] } },
) {
  console.log("[Proxy Route] params ", params);

  if (req.method === "OPTIONS") {
    return NextResponse.json({ body: "OK" }, { status: 200 });
  }

  const authErr = requireServerAuth(req);
  if (authErr) {
    return authErr;
  }

  const rawBaseUrl = req.headers.get("x-base-url")?.trim();
  if (!rawBaseUrl) {
    return NextResponse.json(
      { error: "Missing x-base-url header" },
      { status: 400 },
    );
  }

  let parsedBase: URL;
  try {
    parsedBase = validatePublicHttpUrl(rawBaseUrl);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Blocked or invalid x-base-url",
      },
      { status: 403 },
    );
  }

  const serverConfig = getServerSideConfig();

  // remove path params from searchParams
  req.nextUrl.searchParams.delete("path");
  req.nextUrl.searchParams.delete("provider");

  const subpath = params.path
    .filter((seg) => seg !== ".." && seg !== ".")
    .join("/");
  const cleanBase = parsedBase.toString().replace(/\/+$/, "");
  const query = req.nextUrl.searchParams.toString();
  const fetchUrl = `${cleanBase}/${subpath}${query ? `?${query}` : ""}`;

  const skipHeaders = ["connection", "host", "origin", "referer", "cookie"];
  const headers = new Headers(
    Array.from(req.headers.entries()).filter((item) => {
      if (
        item[0].indexOf("x-") > -1 ||
        item[0].indexOf("sec-") > -1 ||
        skipHeaders.includes(item[0])
      ) {
        return false;
      }
      return true;
    }),
  );

  // Only inject server OpenAI API key for the exact official OpenAI origin
  if (parsedBase.origin === "https://api.openai.com") {
    if (!serverConfig.apiKey) {
      return NextResponse.json(
        { error: "OpenAI API key not configured" },
        { status: 500 },
      );
    }
    headers.set("Authorization", `Bearer ${serverConfig.apiKey}`);
  }

  try {
    const reqBody =
      req.method === "GET" || req.method === "HEAD"
        ? null
        : await req.arrayBuffer();
    if (reqBody && reqBody.byteLength > MAX_PROXY_BODY_BYTES) {
      return NextResponse.json(
        { error: "Request body too large" },
        { status: 413 },
      );
    }

    const res = await safeFetch(fetchUrl, {
      method: req.method,
      headers,
      body: reqBody,
      timeoutMs: 60 * 1000,
      maxBytes: MAX_PROXY_BODY_BYTES,
      maxRedirects: 2,
    });

    const newHeaders = new Headers(res.headers);
    newHeaders.delete("www-authenticate");
    newHeaders.set("X-Accel-Buffering", "no");
    newHeaders.delete("content-encoding");

    return new Response(Buffer.from(res.bytes), {
      status: res.status,
      statusText: res.statusText,
      headers: newHeaders,
    });
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return NextResponse.json({ error: err.message }, { status: 413 });
    }
    const msg = err instanceof Error ? err.message : "Proxy request failed";
    const status = /blocked|private|loopback|invalid/i.test(msg) ? 403 : 502;
    return NextResponse.json({ error: msg }, { status });
  }
}
