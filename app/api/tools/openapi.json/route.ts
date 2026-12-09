import { NextRequest, NextResponse } from "next/server";
import { requireServerAuth } from "../../require-auth";

export async function GET(req: NextRequest) {
  const authErr = requireServerAuth(req);
  if (authErr) return authErr;
  const spec = {
    openapi: "3.0.3",
    info: {
      title: "NcoDer Local Toolkit",
      version: "1.0.0",
      description:
        "Built-in NcoDer server tools for fetching web pages, evaluating math expressions, and reading current date/time.",
    },
    servers: [{ url: "/api/tools" }],
    paths: {
      "/fetch-url": {
        post: {
          operationId: "fetchWebPage",
          summary: "Fetch and extract readable text from a public URL",
          description:
            "Fetches a public http(s) URL server-side and returns clean readable text or JSON.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["url"],
                  properties: {
                    url: {
                      type: "string",
                      description: "The public http(s) URL to fetch.",
                    },
                    maxChars: {
                      type: "integer",
                      description:
                        "Maximum characters to return (default 12000).",
                    },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "Extracted text content from the URL",
            },
          },
        },
      },
      "/math": {
        post: {
          operationId: "evaluateMath",
          summary: "Safely evaluate a mathematical expression",
          description:
            "Evaluates arithmetic and scientific math expressions like sqrt(144) + 2^5.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["expression"],
                  properties: {
                    expression: {
                      type: "string",
                      description: "Mathematical expression to evaluate.",
                    },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description: "Evaluated numeric result",
            },
          },
        },
      },
      "/time": {
        get: {
          operationId: "getCurrentTime",
          summary: "Get current date and time",
          description:
            "Returns the current ISO timestamp and formatted local time.",
          parameters: [
            {
              name: "timeZone",
              in: "query",
              required: false,
              description:
                "Optional IANA time zone (e.g., America/New_York, UTC).",
              schema: {
                type: "string",
              },
            },
          ],
          responses: {
            "200": {
              description: "Current date and time details",
            },
          },
        },
      },
    },
  };

  return NextResponse.json(spec);
}
