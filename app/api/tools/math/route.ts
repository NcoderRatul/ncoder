import { NextRequest, NextResponse } from "next/server";
import { requireServerAuth } from "../../require-auth";

type Token =
  | { type: "num"; value: number }
  | { type: "id"; value: string }
  | { type: "op"; value: string }
  | { type: "paren"; value: "(" | ")" }
  | { type: "comma"; value?: undefined };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
};

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  log: Math.log10,
  ln: Math.log,
  exp: Math.exp,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
};

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = "";
      while (i < expr.length && /[0-9.eE]/.test(expr[i])) {
        if (
          (expr[i] === "e" || expr[i] === "E") &&
          /[+-]/.test(expr[i + 1] ?? "")
        ) {
          numStr += expr[i] + expr[i + 1];
          i += 2;
          continue;
        }
        numStr += expr[i++];
      }
      const value = Number(numStr);
      if (Number.isNaN(value)) {
        throw new Error(`Invalid number '${numStr}'`);
      }
      tokens.push({ type: "num", value });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = "";
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
        id += expr[i++];
      }
      tokens.push({ type: "id", value: id.toLowerCase() });
      continue;
    }
    if ("+-*/%^".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "(" || ch === ")") {
      tokens.push({ type: "paren", value: ch });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
      continue;
    }
    throw new Error(`Unexpected character '${ch}'`);
  }
  return tokens;
}

function evaluateExpression(expr: string): number {
  const tokens = tokenize(expr);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (
      peek()?.type === "op" &&
      (peek()?.value === "+" || peek()?.value === "-")
    ) {
      const op = (consume() as { type: "op"; value: string }).value;
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (
      peek()?.type === "op" &&
      (peek()?.value === "*" || peek()?.value === "/" || peek()?.value === "%")
    ) {
      const op = (consume() as { type: "op"; value: string }).value;
      const right = parsePower();
      if ((op === "/" || op === "%") && right === 0) {
        throw new Error("Division by zero");
      }
      left =
        op === "*" ? left * right : op === "/" ? left / right : left % right;
    }
    return left;
  }

  function parsePower(): number {
    let base = parseUnary();
    if (peek()?.type === "op" && peek()?.value === "^") {
      consume();
      const exp = parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (
      peek()?.type === "op" &&
      (peek()?.value === "+" || peek()?.value === "-")
    ) {
      const op = (consume() as { type: "op"; value: string }).value;
      const val = parseUnary();
      return op === "-" ? -val : val;
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) {
      throw new Error("Unexpected end of expression");
    }
    if (tok.type === "num") {
      consume();
      return tok.value;
    }
    if (tok.type === "paren" && tok.value === "(") {
      consume();
      const val = parseExpression();
      const close = consume();
      if (!close || close.type !== "paren" || close.value !== ")") {
        throw new Error("Missing closing parenthesis");
      }
      return val;
    }
    if (tok.type === "id") {
      consume();
      if (peek()?.type === "paren" && peek()?.value === "(") {
        consume();
        const fn = FUNCTIONS[tok.value];
        if (!fn) {
          throw new Error(`Unknown function '${tok.value}'`);
        }
        const args: number[] = [];
        if (!(peek()?.type === "paren" && peek()?.value === ")")) {
          args.push(parseExpression());
          while (peek()?.type === "comma") {
            consume();
            args.push(parseExpression());
          }
        }
        const close = consume();
        if (!close || close.type !== "paren" || close.value !== ")") {
          throw new Error("Missing closing parenthesis in function call");
        }
        return fn(...args);
      }
      if (tok.value in CONSTANTS) {
        return CONSTANTS[tok.value];
      }
      throw new Error(`Unknown identifier '${tok.value}'`);
    }
    throw new Error(`Unexpected token`);
  }

  const result = parseExpression();
  if (pos < tokens.length) {
    throw new Error("Unexpected trailing tokens");
  }
  return result;
}

export async function POST(req: NextRequest) {
  const authErr = requireServerAuth(req);
  if (authErr) return authErr;

  try {
    const body = await req.json();
    const expression =
      typeof body?.expression === "string" ? body.expression.trim() : "";

    if (!expression || expression.length > 500) {
      return NextResponse.json(
        { error: "Missing or overly long 'expression' field." },
        { status: 400 },
      );
    }

    const result = evaluateExpression(expression);
    if (!Number.isFinite(result)) {
      return NextResponse.json(
        { error: "Expression evaluated to a non-finite value." },
        { status: 400 },
      );
    }

    return NextResponse.json({ expression, result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid math expression" },
      { status: 400 },
    );
  }
}
