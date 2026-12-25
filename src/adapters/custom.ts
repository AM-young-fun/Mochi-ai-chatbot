import crypto from "node:crypto";
import fs from "node:fs/promises";
import type { Brain } from "../core/brain.ts";
import { ChannelAdapter, type ChannelCapability, type ChatTarget, type HistoryMessage } from "../core/channel.ts";
import type { AudioInput, BotReply, FileInput, ImageInput, IncomingMessage, ReplyImage, VideoInput } from "../core/types.ts";
import { isReadableDocument } from "../core/documents.ts";
import { fetchAsDataUrl, fetchBytes, sniffImageMime } from "./util.ts";

/**
 * Custom channel: connect Mochi to any chat backend you run yourself, over a small signed webhook protocol
 * (version 1, documented in docs/custom-channel.md).
 *
 * The owner gives Mochi URIs on their bridge (login, send message, send image / audio / video) and a shared
 * secret. Mochi gives the bridge one callback URI, POST /webhook/custom/<botId>, where it delivers what
 * people write. Every request, in both directions, is JSON signed with HMAC-SHA256 over "<timestamp>.<body>".
 *
 *   Mochi → bridge   login           { type: "login", ... }        → { ok, token?, expiresIn?, account? }
 *   Mochi → bridge   send message    { type: "message", chat, text, replyTo? }
 *   Mochi → bridge   send image      { type: "image", chat, image: { name, mimeType, data, url? }, replyTo? }
 *   Mochi → bridge   send audio      { type: "audio", chat, audio: { name, mimeType, data, voice }, replyTo? }
 *   Mochi → bridge   send video      { type: "video", chat, video: { name, mimeType, data, url? }, replyTo? }
 *   bridge → Mochi   callback        { type: "message", id, chat, sender, text?, images?, audio?, video?, files?, ... }
 *                                    { type: "ping" }
 */

export const PROTOCOL_VERSION = 2;
/** Signed requests older (or newer) than this are refused, so a captured one can't be replayed later. */
const MAX_SKEW_MS = 5 * 60_000;
const MAX_IMAGES_IN = 4;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_CLIP_BYTES = 16 * 1024 * 1024;
const MAX_FILE_BYTES = 16 * 1024 * 1024;
const MAX_MEDIA_IN = 4;

/** A file in the protocol: inline base64, or a URL. Same shape for images, audio and video, both ways. */
export interface CustomMedia {
  url?: string;
  data?: string;
  mimeType?: string;
  name?: string;
  durationMs?: number;
}

/** A file Mochi sends: from disk (a tarot card) or from memory (a voice reply). */
export interface OutgoingMedia {
  name: string;
  mimeType: string;
  file?: string;
  data?: Buffer;
  url?: string;
}

export interface CustomChannelConfig {
  /** Display name for the dashboard, e.g. "My WeCom bridge". */
  name?: string;
  /** Optional. Called on start and whenever a send answers 401; its token goes out as a Bearer header. */
  loginUri?: string;
  /** Required. Where Mochi posts text replies and messages it starts itself. */
  sendMessageUri: string;
  /** Optional. Where Mochi posts pictures. Without it, pictures are left out of replies. */
  sendImageUri?: string;
  /** Optional. Where Mochi posts audio (voice replies, mp3). Without it, voice replies are skipped. */
  sendAudioUri?: string;
  /** Optional. Where Mochi posts video. */
  sendVideoUri?: string;
  /** Shared secret (at least 16 characters) both sides use to sign their requests. */
  secret: string;
}

/** What the bridge posts to the callback URI. */
export interface CustomInbound {
  type: "message" | "ping";
  /** Unique id of the message on the bridge's platform; Mochi answers each id once and echoes it as replyTo. */
  id?: string | number;
  chat?: { id: string | number; kind?: "dm" | "group"; name?: string };
  /** `id` must be the person, stable across messages (not the chat). `name` is what the bot calls them. */
  sender?: { id: string | number; name?: string };
  /** People @-mentioned in the text. `isSelf` marks the bot itself. Mochi swaps "@<id>" in the text for "@<name>". */
  mentions?: { id: string | number; name?: string; isSelf?: boolean }[];
  /** The message this one replies to (a quote), so the model knows who is answering whom. */
  quote?: { id?: string | number; senderId?: string | number; senderName?: string; text?: string; isSelf?: boolean };
  text?: string;
  /** Pictures as a public https URL, or inline as base64 with a mimeType. */
  images?: CustomMedia[];
  /** Voice notes or audio files. Mochi listens to them when it answers, unless the bridge passes its own `transcript`. */
  audio?: (CustomMedia & { transcript?: string })[];
  /** Video clips. Mochi has a video model watch a short clip, or reads stills plus a transcript of a long one. */
  video?: (CustomMedia & { caption?: string })[];
  /** Documents (PDF, Word .docx, text). Give each a `name` with its extension, or a mimeType. Mochi reads the text when it answers. */
  files?: (CustomMedia & { caption?: string })[];
  /** The bot was @-mentioned or replied to. Defaults to true in a dm and false in a group. */
  mentionsBot?: boolean;
  /** The message is aimed at someone else (it mentions or replies to another person). */
  addressesOthers?: boolean;
  /** Milliseconds since the epoch. */
  timestamp?: number;
  /** "async" (default): answer 202 now, send the reply to sendMessageUri. "sync": hold the request and return the reply. */
  replyMode?: "async" | "sync";
}

/** HMAC-SHA256 over "<timestamp>.<body>", hex, prefixed "sha256=". The same function signs both directions. */
export function signCustom(secret: string, timestamp: string, body: string): string {
  return `sha256=${crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`, "utf8").digest("hex")}`;
}

/** A refusal the callback route should answer with this HTTP status. */
export class CustomChannelError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;

export class CustomAdapter extends ChannelAdapter {
  readonly platform = "custom" as const;
  readonly capabilities: ReadonlySet<ChannelCapability> = new Set<ChannelCapability>(["reply", "send", "media"]);

  private running = false;
  private detail = "not started";
  private token = "";
  private tokenExpires = 0;
  private loginInFlight: Promise<void> | null = null;
  private readonly seen = new Map<string, number>();
  /** Per group: display name → the person id that uses it, so two people with one name stay two people. */
  private readonly namesInRoom = new Map<string, Map<string, string>>();
  /** Async replies still being worked on, for tests and shutdown. */
  private readonly inFlight = new Set<Promise<void>>();

  constructor(
    botId: string,
    private readonly config: CustomChannelConfig,
    private readonly brain: Brain,
    private readonly http: Fetch = (...args) => fetch(...args),
    /** Public URL of this bot's callback, sent to the bridge at login so it knows where to deliver. */
    private readonly callbackUrl = "",
  ) {
    super(botId);
  }

  // ── login ──

  async start(): Promise<void> {
    const account = await this.login();
    this.detail = account ?? this.config.name ?? new URL(this.config.sendMessageUri).host;
    this.running = true;
    console.log(`[custom:${this.botId}] connected: ${this.detail}`);
  }

  /** Calls the login URI if there is one. Returns the account name the bridge reports, if any. */
  async login(): Promise<string | undefined> {
    if (!this.config.loginUri) return undefined;
    const res = await this.post(this.config.loginUri, { type: "login", callbackUrl: this.callbackUrl || undefined }, false);
    if (res.ok !== true) throw new Error(`login was refused${res.error ? `: ${String(res.error).slice(0, 160)}` : ""}`);
    this.token = typeof res.token === "string" ? res.token : "";
    const ttl = Number(res.expiresIn);
    // Log in again a minute before the token runs out; no expiresIn means it doesn't expire.
    this.tokenExpires = this.token && ttl > 0 ? Date.now() + Math.max(30, ttl - 60) * 1000 : Infinity;
    const a = res.account;
    return a && typeof a === "object" ? String(a.name ?? a.id ?? "") || undefined : undefined;
  }

  private async ensureLogin(force = false): Promise<void> {
    if (!this.config.loginUri) return;
    if (!force && this.token && Date.now() < this.tokenExpires) return;
    if (!force && !this.token && this.tokenExpires === Infinity) return; // login gave no token: nothing to renew
    this.loginInFlight ??= this.login()
      .then(() => undefined)
      .finally(() => (this.loginInFlight = null));
    await this.loginInFlight;
  }

  /** POST signed JSON to the bridge. A 401 means "log in again", once. */
  private async post(url: string, payload: Record<string, unknown>, authed = true, retry = true): Promise<any> {
    if (authed) await this.ensureLogin();
    const body = JSON.stringify({ version: PROTOCOL_VERSION, botId: this.botId, ...payload });
    const timestamp = String(Date.now());
    const res = await this.http(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-mochi-timestamp": timestamp,
        "x-mochi-signature": signCustom(this.config.secret, timestamp, body),
        ...(authed && this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
      body,
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 401 && authed && retry && this.config.loginUri) {
      await this.ensureLogin(true);
      return this.post(url, payload, authed, false);
    }
    const text = await res.text().catch(() => "");
    if (!res.ok) throw new Error(`${new URL(url).host} answered HTTP ${res.status}${text ? `: ${text.slice(0, 160)}` : ""}`);
    try {
      return text ? JSON.parse(text) : { ok: true };
    } catch {
      return { ok: true };
    }
  }

  // ── inbound callback ──

  /** Constant-time check of the bridge's signature, and of the timestamp so old requests can't be replayed. */
  verify(rawBody: string, signature: string | undefined, timestamp: string | undefined): void {
    if (!signature || !timestamp) throw new CustomChannelError(401, "missing X-Mochi-Signature or X-Mochi-Timestamp (signature)");
    const a = Buffer.from(signCustom(this.config.secret, timestamp, rawBody));
    const b = Buffer.from(signature);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw new CustomChannelError(401, "bad signature");
    const ts = Number(timestamp);
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_SKEW_MS)
      throw new CustomChannelError(401, "bad signature: timestamp is more than 5 minutes off (it is milliseconds since the epoch)");
  }

  /**
   * Called by POST /webhook/custom/<botId>. Returns the JSON body to answer with. In async mode the reply is
   * sent to sendMessageUri afterwards; in sync mode it is returned here.
   */
  async handleWebhook(rawBody: string, signature?: string, timestamp?: string): Promise<Record<string, unknown>> {
    this.verify(rawBody, signature, timestamp);
    let p: CustomInbound;
    try {
      p = JSON.parse(rawBody);
    } catch {
      throw new CustomChannelError(400, "body is not JSON");
    }
    if (p?.type === "ping") return { ok: true, version: PROTOCOL_VERSION, bot: this.botId };
    if (p?.type !== "message") throw new CustomChannelError(400, `unknown type "${String(p?.type)}" (expected "message" or "ping")`);
    if (!p.id || !p.chat?.id || !p.sender?.id) throw new CustomChannelError(400, "a message needs id, chat.id and sender.id");

    const key = `${String(p.chat.id)}:${String(p.id)}`;
    if (this.seen.has(key)) return { ok: true, duplicate: true };
    this.seen.set(key, Date.now());
    if (this.seen.size > 2000) this.seen.delete(this.seen.keys().next().value!);

    const incoming = await this.toIncoming(p);
    if (p.replyMode === "sync") {
      const answer = await this.brain.handle(incoming);
      return { ok: true, reply: answer ? await this.inlineReply(answer) : null };
    }
    const work = this.brain
      .handle(incoming)
      .then(async (answer) => {
        if (!answer) return;
        await this.replyTo(incoming, answer.text, answer.images);
        // The text goes first; the voice follows, and a failure there only logs (same as every other channel).
        if (answer.speak && this.config.sendAudioUri) {
          const voice = await this.voiceOf(answer).catch((err) => {
            console.error(`[custom:${this.botId}] voice failed: ${(err as Error).message}`);
            return null;
          });
          if (voice) await this.sendAudio(this.chatOf(incoming), voice, incoming.ref, true);
        }
      })
      .catch((err) => console.error(`[custom:${this.botId}] reply to ${p.id} failed: ${(err as Error).message}`))
      .finally(() => this.inFlight.delete(work));
    this.inFlight.add(work);
    return { ok: true, accepted: true };
  }

  async drain(): Promise<void> {
    while (this.inFlight.size) await Promise.all([...this.inFlight]);
  }

  /**
   * The name the model sees for this person. Group members are told apart only by these names in the chat
   * transcript, so: no name falls back to the full id (not a suffix that can collide), and a second person
   * using a name someone else in the group already has gets their id appended.
   */
  private displayName(roomId: string, userId: string, raw: unknown, isDirect: boolean): string {
    const base = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 60) || (userId.length > 24 ? `user …${userId.slice(-12)}` : `user ${userId}`);
    if (isDirect) return base;
    let names = this.namesInRoom.get(roomId);
    if (!names) {
      names = new Map();
      this.namesInRoom.set(roomId, names);
      if (this.namesInRoom.size > 500) this.namesInRoom.delete(this.namesInRoom.keys().next().value!);
    }
    const key = base.toLowerCase();
    const owner = names.get(key);
    if (!owner) {
      names.set(key, userId);
      return base;
    }
    return owner === userId ? base : `${base} (#${userId.slice(-6)})`;
  }

  private async toIncoming(p: CustomInbound): Promise<IncomingMessage> {
    const isDirect = p.chat!.kind !== "group";
    // Bridges often send numeric ids; Mochi keys memory and history by string.
    const roomId = String(p.chat!.id);
    const userId = String(p.sender!.id);
    if (!isDirect && userId === roomId)
      console.warn(`[custom:${this.botId}] sender.id equals chat.id in group ${roomId}: everyone in it will look like one person. Send the member's own id as sender.id.`);
    const userName = this.displayName(roomId, userId, p.sender!.name, isDirect);

    // Mentions: who is addressed, and readable "@Name" instead of raw ids in the text.
    let text = String(p.text ?? "");
    const mentions = (Array.isArray(p.mentions) ? p.mentions : []).filter((m) => m && m.id != null).slice(0, 50);
    for (const m of mentions) {
      const name = m.isSelf ? "" : String(m.name ?? "").trim();
      if (name) text = text.split(`@${String(m.id)}`).join(`@${name}`);
    }
    const tagsBot = mentions.some((m) => m.isSelf === true);
    const tagsOthers = mentions.some((m) => m.isSelf !== true);
    const quote = p.quote && typeof p.quote === "object" ? p.quote : undefined;
    const quoteIsBot = quote?.isSelf === true;
    const quoteLine = quote
      ? `[replying to ${quoteIsBot ? "you" : String(quote.senderName ?? "").trim() || (quote.senderId != null ? `user ${String(quote.senderId)}` : "an earlier message")}` +
        `${quote.text ? `: "${String(quote.text).replace(/\s+/g, " ").trim().slice(0, 200)}"` : ""}]`
      : "";

    const images: ImageInput[] = [];
    const videos: VideoInput[] = [];
    const audios: AudioInput[] = [];
    const files: FileInput[] = [];
    const notes: string[] = [];
    for (const img of (Array.isArray(p.images) ? p.images : []).slice(0, MAX_IMAGES_IN)) {
      const got = await this.readImage(img);
      if (got) images.push(got);
      else notes.push("[sent an image, but it could not be read]");
    }
    for (const a of (Array.isArray(p.audio) ? p.audio : []).slice(0, MAX_MEDIA_IN)) {
      const transcript = String(a?.transcript ?? "").trim();
      const note = transcript ? `[voice message] ${transcript}` : `[sent a voice message${describeMedia(a)}]`;
      notes.push(note);
      const got = transcript ? null : this.readClip(a);
      if (got) audios.push({ note, seconds: got.seconds, bytes: got.bytes, load: got.load! });
    }
    for (const v of (Array.isArray(p.video) ? p.video : []).slice(0, MAX_MEDIA_IN)) {
      const caption = String(v?.caption ?? "").trim();
      notes.push(`[sent a video${describeMedia(v)}]${caption ? ` ${caption}` : ""}`);
      // The clip itself, fetched only if the bot answers; the brain has a video model watch it.
      const got = this.readClip(v);
      if (got) videos.push(got);
    }
    for (const f of (Array.isArray(p.files) ? p.files : []).slice(0, MAX_MEDIA_IN)) {
      const caption = String(f?.caption ?? "").trim();
      const name = String(f?.name ?? "").trim().slice(0, 120);
      notes.push(`[sent a file${name ? ` (${name})` : describeMedia(f)}]${caption ? ` ${caption}` : ""}`);
      const got = this.readFile(f);
      if (got) files.push(got);
    }
    return {
      botId: this.botId,
      platform: "custom",
      roomId,
      roomName: p.chat!.name,
      userId,
      userName,
      text: [quoteLine, text.trim(), ...notes].filter(Boolean).join("\n"),
      images,
      videos,
      audios,
      files,
      isDirect,
      // The bridge's own flags win; otherwise work it out from mentions and the quote.
      mentionsBot: p.mentionsBot ?? (isDirect || tagsBot || quoteIsBot),
      addressesOthers: p.addressesOthers ?? (!tagsBot && !quoteIsBot && (tagsOthers || (quote != null && quote.senderId != null))),
      timestamp: Number(p.timestamp) || Date.now(),
      ref: String(p.id),
    };
  }

  /** Inline base64 is checked by its magic bytes; URLs go through the shared downloader (no private hosts). */
  /** A clip or recording to load on demand: inline base64 (capped by MAX_CLIP_BYTES) or a URL through the shared downloader. */
  private readClip(v: CustomMedia | undefined): VideoInput | null {
    const mimeType = v?.mimeType ? String(v.mimeType) : undefined;
    const seconds = Number(v?.durationMs) > 0 ? Number(v!.durationMs) / 1000 : undefined;
    if (v?.data) {
      const buf = Buffer.from(String(v.data), "base64");
      if (!buf.length || buf.length > MAX_CLIP_BYTES) return null;
      return { load: async (max) => (buf.length <= max ? buf : null), bytes: buf.length, mimeType, seconds };
    }
    if (v?.url) {
      const url = String(v.url);
      return { load: (max) => fetchBytes(url, {}, max, `custom:${this.botId}`), mimeType, seconds };
    }
    return null;
  }

  /** A document to load on demand, when Mochi can read its kind: inline base64 or a URL. */
  private readFile(f: CustomMedia | undefined): FileInput | null {
    const mimeType = f?.mimeType ? String(f.mimeType) : undefined;
    const name = String(f?.name ?? "").trim().slice(0, 120) || "document";
    if (!isReadableDocument(f?.name, mimeType)) return null;
    if (f?.data) {
      const buf = Buffer.from(String(f.data), "base64");
      if (!buf.length || buf.length > MAX_FILE_BYTES) return null;
      return { name, mimeType, bytes: buf.length, load: async (max) => (buf.length <= max ? buf : null) };
    }
    if (f?.url) {
      const url = String(f.url);
      return { name, mimeType, load: (max) => fetchBytes(url, {}, max, `custom:${this.botId}`) };
    }
    return null;
  }

  private async readImage(img: { url?: string; data?: string; mimeType?: string }): Promise<ImageInput | null> {
    if (img?.data) {
      const buf = Buffer.from(String(img.data), "base64");
      const mime = sniffImageMime(buf);
      if (!mime || buf.length > MAX_IMAGE_BYTES) return null;
      return { url: `data:${mime};base64,${buf.toString("base64")}`, mimeType: mime };
    }
    if (img?.url) return fetchAsDataUrl(String(img.url), {}, { expectMime: img.mimeType, via: `custom:${this.botId}` });
    return null;
  }

  private async inlineReply(answer: BotReply) {
    const images = [];
    for (const img of answer.images ?? []) images.push(await this.imagePayload(img));
    const audio = [];
    if (answer.speak) {
      const voice = await this.voiceOf(answer).catch((err) => {
        console.error(`[custom:${this.botId}] voice failed: ${(err as Error).message}`);
        return null;
      });
      if (voice) audio.push({ ...(await mediaPayload(voice)), voice: true });
    }
    return { text: answer.text, images, audio };
  }

  /** Voice replies are mp3: the format every platform and browser can play. */
  private async voiceOf(answer: BotReply): Promise<OutgoingMedia | null> {
    if (!answer.speak) return null;
    return { name: "voice.mp3", mimeType: "audio/mpeg", data: await answer.speak("mp3") };
  }

  // ── outbound ──

  private async imagePayload(img: ReplyImage) {
    const data = await fs.readFile(img.file);
    return { name: img.name, mimeType: sniffImageMime(data) ?? "image/jpeg", data: data.toString("base64"), ...(img.url ? { url: img.url } : {}) };
  }

  private chatOf(msg: IncomingMessage): CustomChat {
    return { id: msg.roomId, kind: msg.isDirect ? "dm" : "group", userId: msg.userId };
  }

  private static chatFor(target: ChatTarget): CustomChat {
    return { id: target.id, kind: target.kind, userId: target.userId };
  }

  /** Post audio to the send audio URI. `voice` marks a spoken reply, so a bridge can send it as a voice note. */
  async sendAudio(to: ChatTarget, audio: OutgoingMedia, replyTo?: string, voice = false): Promise<void> {
    if (!this.config.sendAudioUri) throw new Error("no send audio URI is set for this custom channel");
    const chat = CustomAdapter.chatFor(to);
    await this.post(this.config.sendAudioUri, { type: "audio", chat, audio: { ...(await mediaPayload(audio)), voice }, replyTo });
  }

  /** Post a video to the send video URI. */
  async sendVideo(to: ChatTarget, video: OutgoingMedia, replyTo?: string): Promise<void> {
    if (!this.config.sendVideoUri) throw new Error("no send video URI is set for this custom channel");
    const chat = CustomAdapter.chatFor(to);
    await this.post(this.config.sendVideoUri, { type: "video", chat, video: await mediaPayload(video), replyTo });
  }

  async replyTo(msg: IncomingMessage, text: string, images: ReplyImage[] = []): Promise<void> {
    this.require("reply");
    const chat = this.chatOf(msg);
    if (this.config.sendImageUri) {
      for (const img of images) {
        await this.post(this.config.sendImageUri, { type: "image", chat, image: await this.imagePayload(img), replyTo: msg.ref }).catch((err) =>
          console.error(`[custom:${this.botId}] image ${img.name} failed: ${(err as Error).message}`),
        );
      }
    }
    if (text) await this.post(this.config.sendMessageUri, { type: "message", chat, text, replyTo: msg.ref });
  }

  async sendTo(target: ChatTarget, text: string): Promise<void> {
    this.require("send");
    await this.post(this.config.sendMessageUri, { type: "message", chat: CustomAdapter.chatFor(target), text });
  }

  async fetchHistory(_target: ChatTarget, _limit: number): Promise<HistoryMessage[]> {
    this.require("history");
    return [];
  }

  async stop(): Promise<void> {
    this.running = false;
    this.detail = "stopped";
  }

  status() {
    return { running: this.running, detail: this.detail };
  }
}

interface CustomChat {
  id: string;
  kind: "dm" | "group";
  userId?: string;
}

/** The wire form of a file Mochi sends: base64 data, plus the URL when there is a public one. */
async function mediaPayload(m: OutgoingMedia) {
  const data = m.data ?? (m.file ? await fs.readFile(m.file) : Buffer.alloc(0));
  return { name: m.name, mimeType: m.mimeType, data: data.toString("base64"), ...(m.url ? { url: m.url } : {}) };
}

/** " (audio/ogg, 12s)" for the note the model sees; empty when the bridge said nothing about the file. */
function describeMedia(m: CustomMedia | undefined): string {
  const parts = [m?.mimeType ? String(m.mimeType).slice(0, 40) : "", Number(m?.durationMs) > 0 ? `${Math.round(Number(m!.durationMs) / 1000)}s` : ""].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : "";
}
