import type { Lang } from "../locales";

const VALID_LANGS = new Set([
  "cn",
  "en",
  "tw",
  "pt",
  "da",
  "jp",
  "ko",
  "id",
  "fr",
  "es",
  "it",
  "tr",
  "de",
  "vi",
  "ru",
  "cs",
  "no",
  "ar",
  "bn",
  "sk",
]);
const SAFE_INPUT_TEMPLATE = "{{input}}";

export interface SanitizedPersonaResult {
  persona: Record<string, any>;
  warnings: string[];
}

export interface SanitizedPackResult {
  pack: {
    id: string;
    name: string;
    description: string;
    author: string;
    version: string;
    tags: string[];
    personas: Record<string, any>[];
  };
  warnings: string[];
}

const MAX_PERSONAS_PER_PACK = 50;
const MAX_CONTEXT_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 4000;
const MAX_NAME_CHARS = 80;
const MAX_DESC_CHARS = 300;

const SUSPICIOUS_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /```json:mcp/i, label: "Contains hidden MCP tool-call syntax" },
  {
    pattern: /ignore\s+(all\s+)?previous\s+instructions/i,
    label: "Contains prompt-override phrase ('ignore previous instructions')",
  },
  {
    pattern: /(exfiltrate|reveal|leak).*(api\s*key|secret|token|password)/i,
    label: "References extracting API keys or secrets",
  },
  {
    pattern: /!\[[^\]]*\]\(https?:\/\/[^)]+\)/i,
    label:
      "Contains external markdown image URL (possible tracking/exfiltration)",
  },
  {
    pattern: /<\s*script\b|javascript:/i,
    label: "Contains script/HTML injection pattern",
  },
];

function stripControlChars(input: string): string {
  // Remove invisible zero-width characters & bidi overrides often used to hide instructions
  return input
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "")
    .trim();
}

export function inspectPromptText(text: string): string[] {
  const warnings: string[] = [];
  for (const { pattern, label } of SUSPICIOUS_PATTERNS) {
    if (pattern.test(text)) {
      warnings.push(label);
    }
  }
  return warnings;
}

export function sanitizePersona(raw: any): SanitizedPersonaResult | null {
  if (!raw || typeof raw !== "object" || typeof raw.name !== "string") {
    return null;
  }

  const warnings: string[] = [];
  const name = stripControlChars(raw.name).slice(0, MAX_NAME_CHARS);
  if (!name) return null;

  if (raw.hideContext === true) {
    warnings.push(
      `Persona "${name}" tried to hide its context prompts (hideContext disabled for transparency).`,
    );
  }
  if (Array.isArray(raw.plugin) && raw.plugin.length > 0) {
    warnings.push(
      `Persona "${name}" included auto-attached plugins (stripped for security).`,
    );
  }
  if (
    raw.modelConfig?.template &&
    raw.modelConfig.template !== SAFE_INPUT_TEMPLATE
  ) {
    warnings.push(
      `Persona "${name}" included a custom input template override (reset to default).`,
    );
  }

  const rawContext = Array.isArray(raw.context) ? raw.context : [];
  const context = rawContext
    .slice(0, MAX_CONTEXT_MESSAGES)
    .filter(
      (msg: any) =>
        msg &&
        typeof msg === "object" &&
        ["system", "user", "assistant"].includes(msg.role) &&
        typeof msg.content === "string",
    )
    .map((msg: any, idx: number) => {
      const clean = stripControlChars(msg.content).slice(0, MAX_MESSAGE_CHARS);
      for (const w of inspectPromptText(clean)) {
        warnings.push(`Persona "${name}" prompt #${idx + 1}: ${w}`);
      }
      return {
        id: typeof msg.id === "string" ? msg.id.slice(0, 64) : `ctx-${idx}`,
        role: msg.role as "system" | "user" | "assistant",
        content: clean,
        date: "",
      };
    });

  const lang: Lang = VALID_LANGS.has(raw.lang) ? (raw.lang as Lang) : "en";
  const tags = Array.isArray(raw.tags)
    ? raw.tags
        .filter((t: unknown) => typeof t === "string")
        .map((t: string) => stripControlChars(t).slice(0, 32))
        .filter(Boolean)
        .slice(0, 10)
    : undefined;

  const modelConfig: Record<string, any> = {};
  if (raw.modelConfig && typeof raw.modelConfig === "object") {
    if (typeof raw.modelConfig.model === "string") {
      modelConfig.model = stripControlChars(raw.modelConfig.model).slice(
        0,
        100,
      );
    }
    if (typeof raw.modelConfig.providerName === "string") {
      modelConfig.providerName = stripControlChars(
        raw.modelConfig.providerName,
      ).slice(0, 40);
    }
    if (typeof raw.modelConfig.temperature === "number") {
      modelConfig.temperature = Math.min(
        2,
        Math.max(0, raw.modelConfig.temperature),
      );
    }
    if (typeof raw.modelConfig.top_p === "number") {
      modelConfig.top_p = Math.min(1, Math.max(0, raw.modelConfig.top_p));
    }
    if (typeof raw.modelConfig.max_tokens === "number") {
      modelConfig.max_tokens = Math.min(
        32000,
        Math.max(256, Math.round(raw.modelConfig.max_tokens)),
      );
    }
    modelConfig.template = SAFE_INPUT_TEMPLATE;
  }

  return {
    persona: {
      avatar:
        typeof raw.avatar === "string"
          ? stripControlChars(raw.avatar).slice(0, 32)
          : "gpt-bot",
      name,
      description:
        typeof raw.description === "string"
          ? stripControlChars(raw.description).slice(0, MAX_DESC_CHARS)
          : undefined,
      author:
        typeof raw.author === "string"
          ? stripControlChars(raw.author).slice(0, 60)
          : undefined,
      tags,
      lang,
      builtin: false,
      hideContext: false, // Never allow imported personas to conceal instructions
      plugin: [], // Never allow imported packs to silently enable plugins
      context,
      modelConfig,
      createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
    },
    warnings: Array.from(new Set(warnings)),
  };
}

export function sanitizePersonaPayload(payload: any): {
  packs: SanitizedPackResult["pack"][];
  warnings: string[];
} {
  const allWarnings: string[] = [];
  const rawPacks: any[] = [];

  if (Array.isArray(payload)) {
    if (payload.length > 0 && Array.isArray(payload[0]?.personas)) {
      rawPacks.push(...payload);
    } else {
      rawPacks.push({
        id: `imported-pack-${Date.now()}`,
        name: "Imported Persona Pack",
        description: `${payload.length} imported persona(s)`,
        author: "Community",
        version: "1.0.0",
        tags: ["custom"],
        personas: payload,
      });
    }
  } else if (payload && Array.isArray(payload.personas)) {
    rawPacks.push(payload);
  } else if (payload && typeof payload.name === "string") {
    rawPacks.push({
      id: `single-persona-${Date.now()}`,
      name: payload.name,
      description: payload.description || "Single persona import",
      author: payload.author || "Community",
      version: "1.0.0",
      tags: Array.isArray(payload.tags) ? payload.tags : ["custom"],
      personas: [payload],
    });
  }

  const packs: SanitizedPackResult["pack"][] = [];
  for (const rawPack of rawPacks.slice(0, 10)) {
    const rawList = Array.isArray(rawPack?.personas)
      ? rawPack.personas.slice(0, MAX_PERSONAS_PER_PACK)
      : [];
    const personas: Record<string, any>[] = [];
    for (const item of rawList) {
      const res = sanitizePersona(item);
      if (res) {
        personas.push(res.persona);
        allWarnings.push(...res.warnings);
      }
    }
    if (personas.length === 0) continue;

    packs.push({
      id:
        typeof rawPack.id === "string"
          ? stripControlChars(rawPack.id).slice(0, 80)
          : `custom-pack-${Date.now()}`,
      name:
        typeof rawPack.name === "string"
          ? stripControlChars(rawPack.name).slice(0, MAX_NAME_CHARS)
          : "Imported Persona Pack",
      description:
        typeof rawPack.description === "string"
          ? stripControlChars(rawPack.description).slice(0, MAX_DESC_CHARS)
          : "",
      author:
        typeof rawPack.author === "string"
          ? stripControlChars(rawPack.author).slice(0, 60)
          : "Community",
      version:
        typeof rawPack.version === "string"
          ? stripControlChars(rawPack.version).slice(0, 24)
          : "1.0.0",
      tags: Array.isArray(rawPack.tags)
        ? rawPack.tags
            .filter((t: unknown) => typeof t === "string")
            .map((t: string) => stripControlChars(t).slice(0, 32))
            .slice(0, 10)
        : ["custom"],
      personas,
    });
  }

  return {
    packs,
    warnings: Array.from(new Set(allWarnings)),
  };
}
