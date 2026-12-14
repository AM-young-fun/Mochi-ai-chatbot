/**
 * MCP (Model Context Protocol) endpoint for Codex / Claude Code.
 *
 *   POST /mcp            JSON-RPC 2.0, Streamable HTTP transport
 *   Authorization: Bearer <MOCHI_MCP_TOKEN>
 *
 * Deliberately small: the three actions a coding agent needs to touch a live
 * chat - list the bots, read recent messages, send one. Everything else the
 * dashboard does stays in the dashboard.
 */
import type { Express, Request, Response } from "express";
import type { MemoryStore } from "../memory/store.ts";
import type { BotRegistry } from "../core/bots.ts";
import type { ChannelManager } from "../channels/manager.ts";
import type { Platform } from "../core/types.ts";

const PROTOCOL_VERSION = "2025-06-18";

interface Deps {
  store: MemoryStore;
  bots: BotRegistry;
  channels: ChannelManager;
}

interface JsonRpc {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: any;
}

const TOOLS = [
  {
    name: "list_bots",
    description:
      "List the chat bots in this Mochi account with the channels each one is connected to. Use this first when the user talks about 'my bot' and you need its id.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "read_messages",
    description:
      "Read the most recent messages of a chat (group or direct), newest last, with who said what. Use when the user asks what was said in a group, or you need context before answering or sending something.",
    inputSchema: {
      type: "object",
      properties: {
        bot_id: { type: "string" },
        platform: { type: "string", description: "telegram, discord, slack, qq, line, whatsapp, custom or web" },
        room_id: { type: "string", description: "The chat id from list_chats or a previous message." },
        limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      },
      required: ["bot_id", "platform", "room_id"],
    },
  },
  {
    name: "list_chats",
    description:
      "List chats this bot has seen (groups and direct messages) with their last activity. Use to find the room id before reading or sending.",
    inputSchema: {
      type: "object",
      properties: { bot_id: { type: "string" }, limit: { type: "integer", maximum: 200, default: 50 } },
      required: ["bot_id"],
    },
  },
  {
    name: "send_message",
    description:
      "Send a text message to a chat as this bot. Use when the user asks you to post something in a group or DM. For a direct message pass user_id so the platform knows who to address.",
    inputSchema: {
      type: "object",
      properties: {
        bot_id: { type: "string" },
        platform: { type: "string" },
        room_id: { type: "string" },
        text: { type: "string" },
        user_id: { type: "string", description: "Set for a direct message (the person's id)." },
      },
      required: ["bot_id", "platform", "room_id", "text"],
    },
  },
] as const;

function reply(res: Response, id: JsonRpc["id"], result: unknown): void {
  res.json({ jsonrpc: "2.0", id: id ?? null, result });
}

function fail(res: Response, id: JsonRpc["id"], code: number, message: string): void {
  res.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
}

async function callTool(deps: Deps, name: string, args: any): Promise<unknown> {
  switch (name) {
    case "list_bots":
      return deps.bots.list().map((b) => ({
        id: b.id,
        name: b.persona?.name ?? "",
        channels: Object.entries(b.channels)
          .filter(([, v]: any) => v?.enabled)
          .map(([k]) => k),
      }));
    case "list_chats": {
      const rooms = await deps.store.listRooms(String(args?.bot_id ?? ""), Math.min(Number(args?.limit) || 50, 200));
      return rooms.map((r) => ({
        platform: r.platform,
        room_id: r.roomId,
        title: r.title,
        summary: r.summary,
        updated_at: r.updatedAt,
      }));
    }
    case "read_messages": {
      const limit = Math.min(Number(args?.limit) || 20, 100);
      const rows = await deps.store.recentMessages(
        String(args?.bot_id ?? ""),
        String(args?.platform ?? "") as Platform,
        String(args?.room_id ?? ""),
        limit,
      );
      return rows.map((m) => ({
        at: m.ts,
        from: m.isBot ? "bot" : m.userName || m.userId,
        user_id: m.userId,
        text: m.text,
        image: m.hasImage,
      }));
    }
    case "send_message": {
      const bot = deps.bots.get(String(args?.bot_id ?? ""));
      if (!bot) throw new Error(`unknown bot ${String(args?.bot_id ?? "")}`);
      const text = String(args?.text ?? "");
      if (!text.trim()) throw new Error("text is empty");
      await deps.channels.sendToRoom(bot.id, {
        platform: String(args?.platform ?? ""),
        roomId: String(args?.room_id ?? ""),
        isDirect: Boolean(args?.user_id),
        userId: args?.user_id ? String(args.user_id) : undefined,
      }, text);
      return { ok: true };
    }
    default:
      throw new Error(`unknown tool ${name}`);
  }
}

export function mountMcp(app: Express, deps: Deps): void {
  const token = (process.env.MOCHI_MCP_TOKEN || "").trim();
  app.post("/mcp", async (req: Request, res: Response) => {
    if (!token) {
      res.status(503).json({ error: "MCP is off: set MOCHI_MCP_TOKEN" });
      return;
    }
    const auth = String(req.header("authorization") ?? "");
    if (auth !== `Bearer ${token}`) {
      res.status(401).json({ error: "bad or missing bearer token" });
      return;
    }
    const body = req.body as JsonRpc;
    if (Array.isArray(body)) {
      const out = [];
      for (const one of body) out.push(await handle(deps, one));
      res.json(out);
      return;
    }
    const response = await handle(deps, body);
    if (response === null) res.status(202).end();
    else res.json(response);
  });
}

async function handle(deps: Deps, body: JsonRpc): Promise<unknown> {
  if (!body || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    return { jsonrpc: "2.0", id: body?.id ?? null, error: { code: -32600, message: "invalid request" } };
  }
  const id = body.id ?? null;
  switch (body.method) {
    case "initialize":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: body.params?.protocolVersion ?? PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: "mochi", version: "0.3.1" },
        },
      };
    case "notifications/initialized":
    case "notifications/cancelled":
      return null;
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    case "tools/call": {
      const name = String(body.params?.name ?? "");
      try {
        const result = await callTool(deps, name, body.params?.arguments ?? {});
        return {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify(result) }] },
        };
      } catch (err) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: (err as Error)?.message ?? String(err) }],
          },
        };
      }
    }
    default:
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${body.method}` } };
  }
}
