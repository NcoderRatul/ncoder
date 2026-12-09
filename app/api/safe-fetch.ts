import dns from "node:dns/promises";
import { isBlockedIp, validatePublicHttpUrl } from "../lib/ssrf";

export interface SafeFetchOptions {
  method?: string;
  headers?: HeadersInit;
  body?: BodyInit | null;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

export interface SafeFetchResult {
  url: string;
  status: number;
  statusText: string;
  headers: Headers;
  bytes: Uint8Array;
  truncated: boolean;
}

export class PayloadTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Response exceeded maximum allowed size of ${maxBytes} bytes`);
    this.name = "PayloadTooLargeError";
  }
}

async function assertPublicDns(hostname: string): Promise<void> {
  const cleanHost = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  // If literal IP, validatePublicHttpUrl + isBlockedIp already checked it
  if (/^\d+\.\d+\.\d+\.\d+$/.test(cleanHost) || cleanHost.includes(":")) {
    if (isBlockedIp(cleanHost)) {
      throw new Error("Target IP address is private or blocked");
    }
    return;
  }

  const records = await dns.lookup(cleanHost, { all: true });
  if (!records || records.length === 0) {
    throw new Error("Failed to resolve target hostname");
  }
  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      throw new Error(
        "Target hostname resolved to a private or blocked IP address",
      );
    }
  }
}

export async function readLimitedResponse(
  res: Response,
  maxBytes: number,
  allowTruncate = false,
): Promise<{ bytes: Uint8Array; truncated: boolean }> {
  const contentLengthHeader = res.headers.get("content-length");
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (
      Number.isFinite(contentLength) &&
      contentLength > maxBytes &&
      !allowTruncate
    ) {
      await res.body?.cancel().catch(() => {});
      throw new PayloadTooLargeError(maxBytes);
    }
  }

  if (!res.body) {
    return { bytes: new Uint8Array(0), truncated: false };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      if (total + value.byteLength > maxBytes) {
        if (allowTruncate) {
          const remaining = maxBytes - total;
          if (remaining > 0) {
            chunks.push(value.subarray(0, remaining));
            total += remaining;
          }
          truncated = true;
          await reader.cancel().catch(() => {});
          break;
        }
        await reader.cancel().catch(() => {});
        throw new PayloadTooLargeError(maxBytes);
      }

      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return { bytes: merged, truncated };
}

export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const {
    method = "GET",
    headers,
    body = null,
    timeoutMs = 12000,
    maxBytes = 512 * 1024,
    maxRedirects = 3,
  } = options;

  let currentUrl = validatePublicHttpUrl(rawUrl);
  await assertPublicDns(currentUrl.hostname);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    let redirects = 0;
    while (true) {
      const res = await fetch(currentUrl.toString(), {
        method,
        headers,
        body: redirects === 0 ? body : null,
        redirect: "manual",
        signal: controller.signal,
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        await res.body?.cancel().catch(() => {});
        if (!location || redirects >= maxRedirects) {
          throw new Error("Too many redirects or missing redirect location");
        }
        const nextUrl = new URL(location, currentUrl);
        currentUrl = validatePublicHttpUrl(nextUrl.toString());
        await assertPublicDns(currentUrl.hostname);
        redirects += 1;
        continue;
      }

      const { bytes, truncated } = await readLimitedResponse(
        res,
        maxBytes,
        false,
      );
      return {
        url: currentUrl.toString(),
        status: res.status,
        statusText: res.statusText,
        headers: res.headers,
        bytes,
        truncated,
      };
    }
  } finally {
    clearTimeout(timer);
  }
}
