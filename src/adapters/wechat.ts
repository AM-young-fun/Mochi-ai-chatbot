import crypto from "node:crypto";
import fs from "node:fs/promises";
import type { Brain } from "../core/brain.ts";
import { ChannelAdapter, type ChannelCapability, type ChatTarget, type HistoryMessage } from "../core/channel.ts";
import type { ImageInput, IncomingMessage, ReplyImage } from "../core/types.ts";
import { fetchAsDataUrl, splitMessage } from "./util.ts";

/**
 * WeChat adapter (WeChat Official Account platform, 微信公众平台 Service Account).
 *
 * Only the official, documented integration is used: the account's server configuration (URL + Token +
 * EncodingAESKey) for inbound messages, the access_token flow for auth, the customer service message API
 * (客服消息) for replies, and temporary media upload for pictures. No personal-account or reverse-engineered
 * protocol: those break WeChat's terms and get accounts banned.
 *
 * Like LINE there is no socket. WeChat calls GET /webhook/wechat/:botId once to check the URL (echostr
 * handshake) and POSTs every message to the same path. WeChat waits only 5 seconds for an answer and retries
 * three times, so the route answers "success" at once and the reply goes out later through the customer
 * service API. That API needs a verified Service Account (认证服务号) and only reaches people who wrote to the
 * account in the last 48 hours, which is exactly the case for a reply.
 *
 * Official Accounts only talk one to one, so every chat is a direct message keyed by the person's OpenID.
 */

const API = "https://api.weixin.qq.com";
/** WeChat counts bytes, not characters; 600 characters stays well under its limit even in Chinese. */
const MAX_TEXT = 600;
/** Customer service replies allowed per incoming message is small; don't flood one answer into many. */
const MAX_CHUNKS = 4;
/** Signed requests older than this are refused, so a captured delivery can't be replayed later. */
const MAX_SKEW_S = 10 * 60;
/** Access token errors that mean "fetch a new token and try once more". */
const TOKEN_ERRORS = new Set([40001, 40014, 41001, 42001]);

export interface WeChatCredentials {
  appId: string;
  appSecret: string;
  /** The Token typed into 服务器配置; used for the request signature. */
  token: string;
  /** 43-character EncodingAESKey. Required for 安全模式 (safe mode) and 兼容模式; empty for 明文模式. */
  encodingAESKey?: string;
}

/** Query string WeChat adds to every callback. */
export interface WeChatQuery {
  signature?: string;
  timestamp?: string;
  nonce?: string;
  echostr?: string;
  encrypt_type?: string;
  msg_signature?: string;
  openid?: string;
}

type Fetch = typeof fetch;

// ── signatures and encryption (pure functions, exported for tests) ──

/** sha1 of the sorted parts joined together: WeChat's signature for both plain and encrypted callbacks. */
export function wechatSignature(...parts: string[]): string {
  return crypto.createHash("sha1").update([...parts].sort().join("")).digest("hex");
}

function safeEqual(a: string, b: string | undefined): boolean {
  if (!b) return false;
  const x = Buffer.from(a);
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function aesKey(encodingAESKey: string): Buffer {
  const key = Buffer.from(`${encodingAESKey}=`, "base64");
  if (key.length !== 32) throw new Error("EncodingAESKey must be the 43-character key from 服务器配置");
  return key;
}

/** Decrypt an <Encrypt> payload: AES-256-CBC, IV = first 16 bytes of the key, PKCS#7 padded to 32 bytes. */
export function wechatDecrypt(encrypted: string, encodingAESKey: string, appId: string): string {
  const key = aesKey(encodingAESKey);
  const decipher = crypto.createDecipheriv("aes-256-cbc", key, key.subarray(0, 16));
  decipher.setAutoPadding(false);
  const padded = Buffer.concat([decipher.update(Buffer.from(encrypted, "base64")), decipher.final()]);
  const pad = padded[padded.length - 1];
  if (pad < 1 || pad > 32) throw new Error("bad WeChat payload padding");
  const plain = padded.subarray(0, padded.length - pad);
  // 16 random bytes · 4-byte big-endian length · message · AppID
  const len = plain.readUInt32BE(16);
  const msg = plain.subarray(20, 20 + len).toString("utf8");
  const from = plain.subarray(20 + len).toString("utf8");
  if (from !== appId) throw new Error("WeChat payload is for a different AppID");
  return msg;
}

/** The inverse of wechatDecrypt. Mochi answers "success" in plain text, so this is used by tests and tools. */
export function wechatEncrypt(message: string, encodingAESKey: string, appId: string): string {
  const key = aesKey(encodingAESKey);
  const msg = Buffer.from(message, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(msg.length);
  const body = Buffer.concat([crypto.randomBytes(16), len, msg, Buffer.from(appId, "utf8")]);
  const pad = 32 - (body.length % 32);
  const cipher = crypto.createCipheriv("aes-256-cbc", key, key.subarray(0, 16));
  cipher.setAutoPadding(false);
  return Buffer.concat([cipher.update(Buffer.concat([body, Buffer.alloc(pad, pad)])), cipher.final()]).toString("base64");
}

/**
 * WeChat's callback XML is one flat <xml> element of fields, with or without CDATA. A regex reads it, so no
 * XML parser (and no entity expansion) ever touches a body that arrived from the internet.
 */
export function parseWeChatXml(xml: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of xml.matchAll(/<(\w+)>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))\s*<\/\1>/g)) {
    if (m[1] === "xml") continue;
    out[m[1]] = m[2] ?? m[3] ?? "";
  }
  return out;
}

export class WeChatAdapter extends ChannelAdapter {
  readonly platform = "wechat" as const;
  readonly capabilities: ReadonlySet<ChannelCapability> = new Set<ChannelCapability>(["reply", "send", "media", "typing"]);

  private detail = "not started";
  private running = false;
  private accessToken = "";
  private tokenExpires = 0;
  private tokenInFlight: Promise<string> | null = null;
  /** WeChat retries a delivery it thinks timed out; answer each message once. */
  private readonly seen = new Map<string, number>();
  /** Work started by webhooks that answered WeChat already. Tests and shutdown wait on it. */
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    botId: string,
    private readonly creds: WeChatCredentials,
    private readonly brain: Brain,
    private readonly http: Fetch = (...args) => fetch(...args),
  ) {
    super(botId);
  }

  // ── auth ──

  /** Logging in is fetching an access token: it proves the AppID and AppSecret and that this server's IP is allowed. */
  async start(): Promise<void> {
    await this.token(true).catch((err) => {
      throw new Error(`WeChat refused the AppID / AppSecret (${(err as Error).message})`);
    });
    this.detail = `AppID ${this.creds.appId}${this.creds.encodingAESKey ? " · encrypted callbacks" : ""}`;
    this.running = true;
    console.log(`[wechat:${this.botId}] connected, ${this.detail}`);
  }

  /**
   * A cached access token. Uses the stable_token endpoint, which hands every caller the same token until it
   * expires, so Mochi doesn't log out another tool that uses the same account. One request at a time.
   */
  async token(force = false): Promise<string> {
    if (!force && this.accessToken && Date.now() < this.tokenExpires) return this.accessToken;
    if (this.tokenInFlight) return this.tokenInFlight;
    this.tokenInFlight = (async () => {
      const res = await this.http(`${API}/cgi-bin/stable_token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ grant_type: "client_credential", appid: this.creds.appId, secret: this.creds.appSecret, force_refresh: false }),
        signal: AbortSignal.timeout(15_000),
      });
      const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; errcode?: number; errmsg?: string };
      if (!body.access_token) throw new Error(describeError(body.errcode, body.errmsg ?? `HTTP ${res.status}`));
      this.accessToken = body.access_token;
      // Refresh five minutes early so a reply never goes out with a token that dies on the way.
      this.tokenExpires = Date.now() + Math.max(60, (body.expires_in ?? 7200) - 300) * 1000;
      return this.accessToken;
    })().finally(() => (this.tokenInFlight = null));
    return this.tokenInFlight;
  }

  /** Call an API that takes ?access_token=, refreshing the token once if WeChat says it is stale. */
  private async call(path: string, init: { json?: unknown; form?: FormData; method?: string } = {}, retry = true): Promise<any> {
    const token = await this.token();
    const sep = path.includes("?") ? "&" : "?";
    const res = await this.http(`${API}${path}${sep}access_token=${encodeURIComponent(token)}`, {
      method: init.method ?? (init.json || init.form ? "POST" : "GET"),
      headers: init.json ? { "content-type": "application/json" } : undefined,
      body: init.json ? JSON.stringify(init.json) : init.form,
      signal: AbortSignal.timeout(20_000),
    });
    const type = res.headers.get("content-type") ?? "";
    if (!type.includes("json") && !type.startsWith("text/")) return Buffer.from(await res.arrayBuffer());
    const body = (await res.json().catch(() => ({}))) as { errcode?: number; errmsg?: string };
    if (body.errcode && TOKEN_ERRORS.has(body.errcode) && retry) {
      this.accessToken = "";
      await this.token(true);
      return this.call(path, init, false);
    }
    if (body.errcode) throw new Error(describeError(body.errcode, body.errmsg));
    if (!res.ok) throw new Error(`WeChat ${path.split("?")[0]} HTTP ${res.status}`);
    return body;
  }

  // ── inbound callback ──

  private checkSignature(q: WeChatQuery): void {
    if (!q.timestamp || !q.nonce || !safeEqual(wechatSignature(this.creds.token, q.timestamp, q.nonce), q.signature))
      throw new Error("bad WeChat signature");
    const ts = Number(q.timestamp);
    if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > MAX_SKEW_S) throw new Error("bad WeChat signature: timestamp too old");
  }

  /** GET handshake when the URL is saved in 服务器配置: echo echostr back if the signature is ours. */
  async verifyWebhook(query: WeChatQuery): Promise<string> {
    this.checkSignature(query);
    return String(query.echostr ?? "");
  }

  /**
   * Called by POST /webhook/wechat/:botId. Checks the signature (and decrypts in safe mode), then returns
   * "success" right away; the answer goes out through the customer service API when the brain has one.
   */
  async handleWebhook(rawBody: string, _signature?: string, _timestamp?: string, query: WeChatQuery = {}): Promise<string> {
    this.checkSignature(query);
    let fields = parseWeChatXml(rawBody);
    if (query.encrypt_type === "aes" || fields.Encrypt) {
      if (!this.creds.encodingAESKey) throw new Error("WeChat sent an encrypted message but no EncodingAESKey is set for this bot");
      const encrypted = fields.Encrypt ?? "";
      if (!safeEqual(wechatSignature(this.creds.token, query.timestamp!, query.nonce!, encrypted), query.msg_signature))
        throw new Error("bad WeChat signature (msg_signature)");
      fields = parseWeChatXml(wechatDecrypt(encrypted, this.creds.encodingAESKey, this.creds.appId));
    }

    const id = fields.MsgId || `${fields.FromUserName}:${fields.CreateTime}:${fields.Event ?? fields.MsgType}`;
    if (this.seen.has(id)) return "success";
    this.seen.set(id, Date.now());
    if (this.seen.size > 1000) this.seen.delete(this.seen.keys().next().value!);

    const work = this.onMessage(fields)
      .catch((err) => console.error(`[wechat:${this.botId}] ${fields.MsgType ?? "event"} failed: ${(err as Error).message}`))
      .finally(() => this.inFlight.delete(work));
    this.inFlight.add(work);
    return "success";
  }

  /** Resolves when every message already accepted has been answered (for tests and graceful shutdown). */
  async drain(): Promise<void> {
    while (this.inFlight.size) await Promise.all([...this.inFlight]);
  }

  private async onMessage(f: Record<string, string>): Promise<void> {
    const openId = f.FromUserName;
    if (!openId) return;
    if (f.MsgType === "event") {
      // Follows, menu clicks and scans aren't conversation. Log them so the owner can see the callback works.
      console.log(`[wechat:${this.botId}] ${f.Event ?? "unknown"} event`);
      return;
    }

    const images: ImageInput[] = [];
    const notes: string[] = [];
    let text = "";
    switch (f.MsgType) {
      case "text":
        text = f.Content ?? "";
        break;
      case "image": {
        const img = await this.downloadImage(f.PicUrl, f.MediaId);
        if (img) images.push(img);
        else notes.push("[sent an image, but it could not be downloaded]");
        break;
      }
      case "voice":
        // With 语音识别 switched on WeChat transcribes for us; otherwise only say a voice message came.
        if (f.Recognition) text = f.Recognition;
        else notes.push("[sent a voice message]");
        break;
      case "video":
      case "shortvideo":
        notes.push("[sent a video]");
        break;
      case "location":
        notes.push(`[shared a location${f.Label ? `: ${f.Label}` : ""}]`);
        break;
      case "link":
        notes.push(`[shared a link: ${f.Title ?? ""} ${f.Url ?? ""}]`.replace(/\s+]/, "]"));
        break;
      default:
        notes.push(`[sent a ${f.MsgType ?? "message"}]`);
    }

    const incoming: IncomingMessage = {
      botId: this.botId,
      platform: "wechat",
      roomId: openId,
      userId: openId,
      userName: `WeChat ${openId.slice(-4)}`,
      text: [text.trim(), ...notes].filter(Boolean).join("\n"),
      images,
      isDirect: true,
      mentionsBot: true,
      timestamp: f.CreateTime ? Number(f.CreateTime) * 1000 : Date.now(),
      ref: f.MsgId,
    };

    void this.typing(openId);
    const answer = await this.brain.handle(incoming);
    if (answer) await this.replyTo(incoming, answer.text, answer.images);
  }

  /** PicUrl is a public CDN link; the media API is the fallback (it needs the token, so it is fetched here). */
  private async downloadImage(picUrl?: string, mediaId?: string): Promise<ImageInput | null> {
    if (picUrl) {
      const img = await fetchAsDataUrl(picUrl, {}, { expectMime: "image/jpeg", via: `wechat:${this.botId}` });
      if (img) return img;
    }
    if (!mediaId) return null;
    const token = await this.token();
    return fetchAsDataUrl(`${API}/cgi-bin/media/get?access_token=${encodeURIComponent(token)}&media_id=${encodeURIComponent(mediaId)}`, {}, {
      expectMime: "image/jpeg",
      via: `wechat:${this.botId}`,
    });
  }

  // ── outbound ──

  /** "Typing…" in the chat. Best effort: it only works inside the 48-hour window and never blocks a reply. */
  async typing(openId: string, on = true): Promise<void> {
    await this.call("/cgi-bin/message/custom/typing", { json: { touser: openId, command: on ? "Typing" : "CancelTyping" } }).catch(() => {});
  }

  async replyTo(msg: IncomingMessage, text: string, images: ReplyImage[] = []): Promise<void> {
    this.require("reply");
    const openId = msg.userId || msg.roomId;
    for (const image of images.slice(0, 2)) {
      await this.sendImage(openId, image).catch((err) => console.error(`[wechat:${this.botId}] image ${image.name} failed: ${(err as Error).message}`));
    }
    await this.sendText(openId, text);
  }

  async sendTo(target: ChatTarget, text: string): Promise<void> {
    this.require("send");
    await this.sendText(target.userId ?? target.id, text);
  }

  private async sendText(openId: string, text: string): Promise<void> {
    const chunks = splitMessage(text, MAX_TEXT);
    if (chunks.length > MAX_CHUNKS) {
      chunks.length = MAX_CHUNKS;
      chunks[MAX_CHUNKS - 1] = `${chunks[MAX_CHUNKS - 1].slice(0, MAX_TEXT - 1)}…`;
    }
    for (const content of chunks) await this.call("/cgi-bin/message/custom/send", { json: { touser: openId, msgtype: "text", text: { content } } });
  }

  /** Upload as temporary media (kept 3 days by WeChat), then send it by media_id. */
  async sendImage(openId: string, image: Pick<ReplyImage, "file" | "name">): Promise<void> {
    const data = await fs.readFile(image.file);
    const form = new FormData();
    form.append("media", new Blob([data], { type: "image/jpeg" }), image.name || "image.jpg");
    const up = await this.call("/cgi-bin/media/upload?type=image", { form });
    if (!up?.media_id) throw new Error("WeChat media upload returned no media_id");
    await this.call("/cgi-bin/message/custom/send", { json: { touser: openId, msgtype: "image", image: { media_id: up.media_id } } });
  }

  /** Official Accounts have no API to read old messages. */
  async fetchHistory(_target: ChatTarget, _limit: number): Promise<HistoryMessage[]> {
    this.require("history");
    return [];
  }

  /** Every WeChat chat is one person, so a room is always a DM to that OpenID. */
  targetForRoom(roomId: string): ChatTarget {
    return { kind: "dm", id: roomId, userId: roomId };
  }

  async stop(): Promise<void> {
    this.running = false;
    this.detail = "stopped";
  }

  status() {
    return { running: this.running, detail: this.detail };
  }
}

/** The WeChat errors an owner actually hits, in words that say what to change. */
export function describeError(code: number | undefined, msg = ""): string {
  switch (code) {
    case 40001:
    case 40125:
      return "the AppSecret is wrong (公众平台 → 设置与开发 → 基本配置 → AppSecret)";
    case 40013:
      return "the AppID is wrong";
    case 40164:
    case 61004:
      return `this server's IP isn't on the account's IP whitelist (基本配置 → IP白名单)${msg ? `: ${msg}` : ""}`;
    case 45015:
      return "the person hasn't written to the account in the last 48 hours, so WeChat won't deliver a customer service message";
    case 45047:
      return "too many messages to this person since their last message";
    case 48001:
      return "this account has no customer service message permission; it must be a verified Service Account (认证服务号)";
    default:
      return `WeChat error ${code ?? "?"}${msg ? `: ${msg}` : ""}`;
  }
}
