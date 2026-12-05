import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

/**
 * Thin client for the YooKassa hackathon MCP server.
 * The token never leaves this module: the model only sees our own guarded tools.
 */
export type McpCallLog = (e: { tool: string; ms: number; ok: boolean; error?: string }) => void;

export class YooKassaMcp {
  private client: Client | null = null;
  private connecting: Promise<Client> | null = null;

  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly onCall?: McpCallLog,
  ) {}

  private async connect(): Promise<Client> {
    if (this.client) return this.client;
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      const transport = new StreamableHTTPClientTransport(new URL(this.url), {
        requestInit: { headers: { Authorization: `Bearer ${this.token}` } },
      });
      const client = new Client({ name: "yuka", version: "0.1.0" });
      await client.connect(transport);
      this.client = client;
      return client;
    })();
    try {
      return await this.connecting;
    } finally {
      this.connecting = null;
    }
  }

  async listTools() {
    const c = await this.connect();
    const res = await c.listTools();
    return res.tools;
  }

  /** Calls a tool and returns parsed JSON (or raw text). Retries once on transport errors. */
  async call<T = unknown>(tool: string, args: Record<string, unknown>): Promise<T> {
    const started = Date.now();
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const c = await this.connect();
        const res = await c.callTool({ name: tool, arguments: args });
        const text = extractText(res.content);
        if (res.isError) {
          this.onCall?.({ tool, ms: Date.now() - started, ok: false, error: text });
          throw new McpToolError(tool, text);
        }
        this.onCall?.({ tool, ms: Date.now() - started, ok: true });
        return parseMaybeJson(text) as T;
      } catch (err) {
        if (err instanceof McpToolError || attempt === 1) {
          if (!(err instanceof McpToolError)) {
            this.onCall?.({ tool, ms: Date.now() - started, ok: false, error: String(err) });
          }
          throw err;
        }
        this.client = null; // reconnect once
      }
    }
    throw new Error("unreachable");
  }
}

export class McpToolError extends Error {
  constructor(
    readonly tool: string,
    readonly detail: string,
  ) {
    super(`ЮKassa MCP ${tool}: ${detail}`);
  }
}

function extractText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((c) => (c && typeof c === "object" && "text" in c ? String((c as { text: unknown }).text) : ""))
    .join("\n")
    .trim();
}

function parseMaybeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
