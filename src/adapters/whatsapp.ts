import crypto from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Brain } from "../core/brain.ts";
import { ChannelAdapter, type ChannelCapability, type ChatTarget, type HistoryMessage } from "../core/channel.ts";
import type { AudioInput, FileInput, ImageInput, IncomingMessage, ReplyImage, VideoInput } from "../core/types.ts";
import { isReadableDocument } from "../core/documents.ts";
import { isAudioFile } from "../core/audio.ts";
import { fetchAsDataUrl, fetchBytes, splitMessage } from "./util.ts";

/**
 * WhatsApp adapter (official WhatsApp Business Platform, Cloud API, hosted by Meta).
 *
 * Like LINE there is no socket: Meta pushes events to an HTTPS webhook. The server exposes
 *   GET  /webhook/whatsapp/:botId   Meta's one-time subscription check (hub.verify_token → hub.challenge)
 *   POST /webhook/whatsapp/:botId   deliveries, signed with X-Hub-Signature-256 = sha256=HMAC(appSecret, body)
 * and hands the raw body here. Deliveries are answered with 200 as soon as the signature checks out and the
 * work goes on in the background, because Meta retries (and eventually disables the webhook) when the answer
 * takes too long, and a model reply can take a while.
 *
 * WhatsApp rules that shape this adapter:
 * - A business can only send free-form messages to someone who wrote in the last 24 hours (the "customer
 *   service window"). Replies always fall inside it; scheduled messages to a quiet chat may be refused (131047).
 * - Groups exist only through Meta's Groups API (groups the business number created and people joined by
 *   invite link). Their messages carry group_id; replies go back with recipient_type "group".
 * - Pictures are uploaded to /media first and sent by id, so no public URL is needed.
 */

export const GRAPH_VERSION = "v26.0";
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;
const MAX_TEXT = 4096;
const SEEN_LIMIT = 1000;

export interface WhatsAppConfig {
  /** Permanent (system user) access token with whatsapp_business_messaging. */
  accessToken: string;
  /** Phone number ID from WhatsApp → API Setup (not the phone number itself). */
  phoneNumberId: string;
  /** App secret (App settings → Basic): signs every webhook delivery. */
  appSecret: string;
  /** Any string the owner picks; Meta echoes it once when the webhook is saved. */
  verifyToken: string;
}

interface WaMessage {
  from?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  group_id?: string;
  text?: { body?: string };
  image?: { id?: string; mime_type?: string; caption?: string };
  video?: { id?: string; mime_type?: string; caption?: string };
  audio?: { id?: string; mime_type?: string; voice?: boolean };
  document?: { id?: string; mime_type?: string; filename?: string; caption?: string };
  location?: { name?: string; address?: string; latitude?: number; longitude?: number };
  context?: { from?: string; id?: string };
  reaction?: unknown;
  errors?: { code?: number; title?: string }[];
}

interface WaValue {
  messaging_product?: string;
  metadata?: { phone_number_id?: string; display_phone_number?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: WaMessage[];
  statuses?: { status?: string; errors?: { code?: number; title?: string }[] }[];
}

const digits = (s: string | undefined) => String(s ?? "").replace(/\D/g, "");

export class WhatsAppAdapter extends ChannelAdapter {
  readonly platform = "whatsapp" as const;
  readonly capabilities: ReadonlySet<ChannelCapability> = new Set<ChannelCapability>(["reply", "send", "media", "typing"]);

  private detail = "not started";
  private running = false;
  /** The business number in digits, to tell replies and @-mentions aimed at the bot. */
  private ownNumber = "";
  /** Meta delivers at least once: message ids already handled, so a retry isn't answered twice. */
  private readonly seen = new Set<string>();
  /** Work still running after the webhook was answered (tests wait on it). */
  private readonly inflight = new Set<Promise<void>>();

  constructor(
    botId: string,
    private readonly config: WhatsAppConfig,
    private readonly brain: Brain,
    private readonly http: typeof fetch = (...a) => fetch(...a),
  ) {
    super(botId);
  }

  async start(): Promise<void> {
    const info = await this.api("GET", `/${encodeURIComponent(this.config.phoneNumberId)}?fields=display_phone_number,verified_name`).catch((err) => {
      throw new Error(`WhatsApp rejected this access token or phone number ID (${(err as Error).message})`);
    });
    this.ownNumber = digits(info?.display_phone_number);
    this.detail = `${info?.display_phone_number ?? this.config.phoneNumberId}${info?.verified_name ? ` (${info.verified_name})` : ""}`;
    this.running = true;
    console.log(`[whatsapp:${this.botId}] connected as ${this.detail}`);
  }

  private async api(method: string, path: string, body?: unknown): Promise<any> {
    const isForm = typeof FormData !== "undefined" && body instanceof FormData;
    const res = await this.http(`${GRAPH}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.config.accessToken}`,
        ...(body && !isForm ? { "content-type": "application/json" } : {}),
      },
      body: body ? (isForm ? (body as FormData) : JSON.stringify(body)) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text().catch(() => "");
    let json: any = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      /* not JSON */
    }
    if (!res.ok) {
      const e = json?.error ?? {};
      const err = new Error(`WhatsApp ${method} ${path.split("?")[0]} ${res.status}: ${explain(e.code) ?? e.message ?? text.slice(0, 160)}`);
      (err as any).code = e.code;
      throw err;
    }
    return json;
  }

  /** X-Hub-Signature-256 = "sha256=" + hex(HMAC-SHA256(appSecret, rawBody)). Constant-time compare. */
  verifySignature(rawBody: string, signature: string | undefined): boolean {
    if (!signature) return false;
    const expected = "sha256=" + crypto.createHmac("sha256", this.config.appSecret).update(rawBody, "utf8").digest("hex");
    const a = Buffer.from(expected);
    const b = Buffer.from(String(signature).trim());
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  /** Meta's subscription check: the challenge back when the verify token matches, otherwise null. */
  verifySubscription(query: Record<string, unknown>): string | null {
    const mode = String(query["hub.mode"] ?? "");
    const token = String(query["hub.verify_token"] ?? "");
    const challenge = String(query["hub.challenge"] ?? "");
    if (mode !== "subscribe" || !challenge) return null;
    const a = Buffer.from(token);
    const b = Buffer.from(this.config.verifyToken);
    return a.length === b.length && crypto.timingSafeEqual(a, b) ? challenge : null;
  }

  /** Called by the HTTP route for every delivery. Returns once the signature is checked; the answering goes on. */
  async handleWebhook(rawBody: string, signature: string | undefined): Promise<void> {
    if (!this.verifySignature(rawBody, signature)) throw new Error("bad WhatsApp signature");
    let payload: { object?: string; entry?: { changes?: { field?: string; value?: WaValue }[] }[] };
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return;
    }
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const value = change.value;
        if (change.field !== "messages" || !value) continue;
        // One Meta app can serve several numbers; only answer what was sent to ours.
        if (value.metadata?.phone_number_id && value.metadata.phone_number_id !== this.config.phoneNumberId) continue;
        for (const s of value.statuses ?? []) {
          if (s.status === "failed") console.warn(`[whatsapp:${this.botId}] a message failed: ${s.errors?.map((e) => explain(e.code) ?? e.title).join("; ")}`);
        }
        for (const m of value.messages ?? []) {
          if (!m.id || this.seen.has(m.id)) continue;
          this.seen.add(m.id);
          if (this.seen.size > SEEN_LIMIT) this.seen.delete(this.seen.values().next().value!);
          const name = value.contacts?.find((c) => c.wa_id === m.from)?.profile?.name;
          const job = this.onMessage(m, name)
            .catch((err) => console.error(`[whatsapp:${this.botId}] message ${m.type} failed: ${(err as Error).message}`))
            .finally(() => this.inflight.delete(job));
          this.inflight.add(job);
        }
      }
    }
  }

  /** Resolves when every message handed over so far has been answered. */
  async idle(): Promise<void> {
    while (this.inflight.size) await Promise.all([...this.inflight]);
  }

  private async onMessage(m: WaMessage, profileName: string | undefined): Promise<void> {
    if (!m.from || m.type === "reaction" || m.type === "system") return;
    const isDirect = !m.group_id;
    const roomId = m.group_id ?? m.from;

    const images: ImageInput[] = [];
    const videos: VideoInput[] = [];
    const audios: AudioInput[] = [];
    const files: FileInput[] = [];
    const notes: string[] = [];
    let text = "";
    switch (m.type) {
      case "text":
        text = m.text?.body ?? "";
        break;
      case "image": {
        text = m.image?.caption ?? "";
        const img = m.image?.id ? await this.downloadImage(m.image.id, m.image.mime_type) : null;
        if (img) images.push(img);
        else notes.push("[sent an image, but it could not be downloaded]");
        break;
      }
      case "sticker":
        notes.push("[sent a sticker]");
        break;
      case "audio": {
        const note = "[sent a voice message]";
        notes.push(note);
        // WhatsApp marks notes recorded in the chat; anything else is a forwarded or attached audio file.
        const mediaId = m.audio?.id;
        if (mediaId) audios.push({ note, name: m.audio?.voice === false ? "audio" : undefined, load: (max) => this.downloadMedia(mediaId, max) });
        break;
      }
      case "video":
        text = m.video?.caption ?? "";
        notes.push("[sent a video]");
        if (m.video?.id) {
          const mediaId = m.video.id;
          videos.push({ mimeType: m.video.mime_type, load: (max) => this.downloadMedia(mediaId, max) });
        }
        break;
      case "document":
        text = m.document?.caption ?? "";
        notes.push(`[sent a file${m.document?.filename ? ` (${m.document.filename})` : ""}]`);
        if (m.document?.id && isAudioFile(m.document.filename, m.document.mime_type)) {
          const mediaId = m.document.id;
          audios.push({ note: notes[notes.length - 1], name: m.document.filename || "audio", load: (max) => this.downloadMedia(mediaId, max) });
        } else if (m.document?.id && isReadableDocument(m.document.filename, m.document.mime_type)) {
          const mediaId = m.document.id;
          files.push({ name: m.document.filename || "document", mimeType: m.document.mime_type, load: (max) => this.downloadMedia(mediaId, max) });
        }
        break;
      case "location": {
        const l = m.location ?? {};
        notes.push(`[shared a location${l.name ? `: ${l.name}` : ""}${l.address ? `, ${l.address}` : ""}]`);
        break;
      }
      case "unsupported":
        notes.push("[sent a kind of message WhatsApp doesn't pass to bots]");
        break;
      default:
        notes.push(`[sent a ${m.type ?? "message"}]`);
    }

    // In a group, a message is for the bot when it replies to one of the bot's messages or @-mentions its
    // number. It is for someone else when it replies to or @-mentions another person.
    const repliedTo = digits(m.context?.from);
    const mentioned = [...text.matchAll(/@(\+?\d{6,15})/g)].map((x) => digits(x[1]));
    const own = this.ownNumber;
    const tagsBot = Boolean(own) && (repliedTo === own || mentioned.includes(own));
    const tagsOther = (repliedTo !== "" && repliedTo !== own) || mentioned.some((d) => d !== own);

    const incoming: IncomingMessage = {
      botId: this.botId,
      platform: "whatsapp",
      roomId,
      roomName: isDirect ? undefined : `WhatsApp group ${roomId.slice(-6)}`,
      userId: m.from,
      userName: profileName?.trim() || `WhatsApp ${m.from.slice(-4)}`,
      text: [text.trim(), ...notes].filter(Boolean).join("\n"),
      images,
      videos,
      audios,
      files,
      isDirect,
      mentionsBot: isDirect || tagsBot,
      addressesOthers: !isDirect && !tagsBot && tagsOther,
      timestamp: m.timestamp ? Number(m.timestamp) * 1000 : undefined,
      ref: m.id,
    };

    // Blue ticks plus "typing…" while the model thinks; never worth failing the reply over.
    if (incoming.mentionsBot) await this.showTyping(m.id!).catch(() => {});

    const answer = await this.brain.handle(incoming);
    if (!answer) return;
    await this.replyTo(incoming, answer.text, answer.images);
    if (answer.speak) {
      await this.sendVoice(incoming, answer.speak).catch((e) => console.error(`[whatsapp:${this.botId}] voice failed: ${(e as Error).message}`));
    }
  }

  private async downloadImage(mediaId: string, mime?: string): Promise<ImageInput | null> {
    // Two steps: the media id gives a short-lived URL, which also needs the access token.
    const meta = await this.api("GET", `/${encodeURIComponent(mediaId)}`).catch(() => null);
    if (!meta?.url) return null;
    return fetchAsDataUrl(meta.url, { authorization: `Bearer ${this.config.accessToken}` }, { expectMime: mime ?? meta.mime_type, via: `whatsapp:${this.botId}` });
  }

  /** Any media file (a video) by id, up to maxBytes; the media lookup tells its size before the download. */
  private async downloadMedia(mediaId: string, maxBytes: number): Promise<Buffer | null> {
    const meta = await this.api("GET", `/${encodeURIComponent(mediaId)}`).catch(() => null);
    if (!meta?.url || Number(meta.file_size ?? 0) > maxBytes) return null;
    return fetchBytes(meta.url, { authorization: `Bearer ${this.config.accessToken}` }, maxBytes, `whatsapp:${this.botId}`);
  }

  private async showTyping(messageId: string): Promise<void> {
    await this.api("POST", `/${this.config.phoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      status: "read",
      message_id: messageId,
      typing_indicator: { type: "text" },
    });
  }

  private recipient(target: ChatTarget): { recipient_type: "individual" | "group"; to: string } {
    return target.kind === "group" ? { recipient_type: "group", to: target.id } : { recipient_type: "individual", to: target.userId ?? target.id };
  }

  private async send(target: ChatTarget, message: Record<string, unknown>, quote?: string): Promise<void> {
    await this.api("POST", `/${this.config.phoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      ...this.recipient(target),
      ...(quote ? { context: { message_id: quote } } : {}),
      ...message,
    });
  }

  /** Upload a file to WhatsApp's media store and return its id. */
  private async upload(data: Buffer, mimeType: string, filename: string): Promise<string> {
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", mimeType);
    form.append("file", new Blob([new Uint8Array(data)], { type: mimeType }), filename);
    const res = await this.api("POST", `/${this.config.phoneNumberId}/media`, form);
    if (!res?.id) throw new Error("WhatsApp media upload returned no id");
    return String(res.id);
  }

  async replyTo(msg: IncomingMessage, text: string, images: ReplyImage[] = []): Promise<void> {
    this.require("reply");
    const target: ChatTarget = msg.isDirect ? { kind: "dm", id: msg.roomId, userId: msg.userId } : { kind: "group", id: msg.roomId };
    // Pictures first (like the other channels), then the text. In a group the first message quotes the one it answers.
    let quote = msg.isDirect ? undefined : msg.ref;
    for (const img of images.slice(0, 4)) {
      try {
        const id = await this.upload(await readFile(img.file), "image/jpeg", img.name);
        await this.send(target, { type: "image", image: { id } }, quote);
        quote = undefined;
      } catch (err) {
        console.error(`[whatsapp:${this.botId}] image ${img.name} failed: ${(err as Error).message}`);
      }
    }
    for (const chunk of splitMessage(text, MAX_TEXT)) {
      await this.send(target, { type: "text", text: { body: chunk, preview_url: false } }, quote);
      quote = undefined;
    }
  }

  /** The spoken reply as an mp3 audio message (WhatsApp plays audio/mpeg). */
  async sendVoice(msg: IncomingMessage, speak: (format: "mp3") => Promise<Buffer>): Promise<void> {
    const target: ChatTarget = msg.isDirect ? { kind: "dm", id: msg.roomId, userId: msg.userId } : { kind: "group", id: msg.roomId };
    const id = await this.upload(await speak("mp3"), "audio/mpeg", "voice.mp3");
    await this.send(target, { type: "audio", audio: { id } });
  }

  async sendTo(target: ChatTarget, text: string): Promise<void> {
    this.require("send");
    for (const chunk of splitMessage(text, MAX_TEXT)) await this.send(target, { type: "text", text: { body: chunk, preview_url: false } });
  }

  /** The Cloud API has no message history for bots. */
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

/** Plain words for the WhatsApp errors an owner is likely to meet. */
export function explain(code: unknown): string | undefined {
  switch (Number(code)) {
    case 190:
      return "the access token expired or is invalid. Use a permanent system user token.";
    case 131047:
      return "more than 24 hours have passed since this person last wrote, so WhatsApp only allows approved template messages.";
    case 131030:
      return "this phone number isn't on the test number's allowed list (WhatsApp → API Setup → To).";
    case 131026:
      return "the message couldn't be delivered (the number may not be on WhatsApp).";
    case 130429:
    case 131056:
      return "WhatsApp is rate-limiting this number. Wait a moment and try again.";
    case 100:
      return "WhatsApp says a parameter is wrong. Check the phone number ID.";
    default:
      return undefined;
  }
}
