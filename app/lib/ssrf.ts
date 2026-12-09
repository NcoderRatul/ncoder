const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
]);

const BLOCKED_SUFFIXES = [
  ".local",
  ".internal",
  ".localhost",
  ".arpa",
  ".nip.io",
  ".sslip.io",
  ".xip.io",
  ".localtest.me",
];

function parseIPv4(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const p of parts) {
    // Reject leading-zero octal / hex / non-decimal forms
    if (!/^(0|[1-9]\d{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0], nums[1], nums[2], nums[3]];
}

function isBlockedIPv4Parts([a, b, c]: [
  number,
  number,
  number,
  number,
]): boolean {
  if (a === 0) return true; // 0.0.0.0/8 ("this network")
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 (benchmarking)
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 (TEST-NET-2)
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 (TEST-NET-3)
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved/broadcast
  return false;
}

export function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .split("%")[0];
  if (!ip) return true;

  const v4 = parseIPv4(ip);
  if (v4) {
    return isBlockedIPv4Parts(v4);
  }

  // IPv6 checks
  if (
    ip === "::" ||
    ip === "::1" ||
    ip === "0:0:0:0:0:0:0:1" ||
    ip === "0:0:0:0:0:0:0:0"
  ) {
    return true;
  }

  // IPv4-mapped IPv6 (::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (ip.startsWith("::ffff:")) {
    const rest = ip.slice("::ffff:".length);
    const mappedV4 = parseIPv4(rest);
    if (mappedV4) return isBlockedIPv4Parts(mappedV4);
    const hexMatch = rest.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const bytes: [number, number, number, number] = [
        (hi >> 8) & 0xff,
        hi & 0xff,
        (lo >> 8) & 0xff,
        lo & 0xff,
      ];
      return isBlockedIPv4Parts(bytes);
    }
    return true;
  }

  // ULA fc00::/7 (fc00..fdff), link-local fe80::/10 (fe80..febf), multicast ff00::/8
  const firstHextetMatch = ip.match(/^([0-9a-f]{1,4}):/);
  if (firstHextetMatch) {
    const first = parseInt(firstHextetMatch[1], 16);
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10
    if ((first & 0xff00) === 0xff00) return true; // ff00::/8
  }

  // If it's a hostname/unknown non-standard IP string, fail closed unless clearly valid global IPv6
  if (!ip.includes(":")) return true;

  return false;
}

export function validatePublicHttpUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Invalid URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are allowed");
  }

  if (parsed.username || parsed.password) {
    throw new Error("URLs containing credentials are not allowed");
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) {
    throw new Error("Missing URL hostname");
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    throw new Error("Access to local or internal hosts is blocked");
  }

  // Block alternative integer/hex/octal IP encodings (e.g., 2130706433, 0x7f000001, 0177.0.0.1)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) {
    throw new Error("Numeric or hex IP hostnames are blocked");
  }
  if (/^\d+(\.\d+){1,3}$/.test(host)) {
    const v4 = parseIPv4(host);
    if (!v4 || isBlockedIPv4Parts(v4)) {
      throw new Error(
        "Access to private, loopback, or non-standard IP addresses is blocked",
      );
    }
  }
  if (host.includes(":") && isBlockedIp(host)) {
    throw new Error("Access to private or loopback IPv6 addresses is blocked");
  }

  return parsed;
}
