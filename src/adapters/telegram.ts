import { Bot, InputFile, type Context } from "grammy";
import type { Brain } from "../core/brain.ts";
import { ChannelAdapter, type ChannelCapability, type ChatTarget, type HistoryMessage } from "../core/channel.ts";
import type { AudioInput, FileInput, ImageInput, IncomingMessage, ReplyImage, VideoInput } from "../core/types.ts";
import { isReadableDocument } from "../core/documents.ts";
import { isAudioFile } from "../core/audio.ts";
import { fetchAsDataUrl, fetchBytes, splitMessage } from "./util.ts";

/** The Bot API only lets bots download files up to 20 MB. */
const TELEGRAM_MAX_DOWNLOAD = 20 * 1024 * 1024;
import { proxyAgent } from "../core/proxy.ts";

/**
 * Telegram adapter (long polling). To let Mochi read all group messages (for memory),
 * disable "Group Privacy" for the bot in @BotFather → Bot Settings.
 *
 * The Bot API has no "read history" endpoint, so this channel declares "history" as
 * unsupported and Mochi falls back to its own database for older messages.
 */
export class TelegramAdapter extends ChannelAdapter {
  readonly platform = "telegram" as const;
  readonly capabilities: ReadonlySet<ChannelCapability> = new Set<ChannelCapability>([
    "reply",
    "send",
    "media",
    "typing",
  ]);

  private bot: Bot | null = null;
  private detail = "not started";
  private running = false;
  /** Last message per chat, so replyTo() can attach a reply_to_message. */
  private readonly lastByRoom = new Map<string, { chatId: number; messageId: number }>();

  constructor(
    botId: string,
    private readonly token: string,
    private readonly brain: Brain,
  ) {
    super(botId);
  }

  async start(): Promise<void> {
    // Node ignores the OS proxy; if HTTPS_PROXY is set, send Telegram traffic through it.
    const agent = proxyAgent();
    const bot = new Bot(this.token, agent ? { client: { baseFetchConfig: { agent, compress: true } } } : undefined);
    await bot.init();
    const me = bot.botInfo;
    bot.on(["message:text", "message:photo", "message:video", "message:video_note", "message:animation", "message:voice", "message:audio", "message:document"], (ctx) =>
      void this.onMessage(ctx, me.id, me.username).catch((e) => console.error(`[telegram:${this.botId}]`, e)),
    );
    bot.catch((err) => console.error(`[telegram:${this.botId}]`, err.message));
    this.bot = bot;
    this.detail = `@${me.username}`;
    this.running = true;
    // A 409 here means another instance is polling this same bot token. That must not take the
    // whole process down with it — it used to: the rejection was unhandled and QQ, Discord and
    // Slack died along with Telegram. Report it and keep the other channels alive.
    void bot
      .start({ drop_pending_updates: true, onStart: () => console.log(`[telegram] polling as @${me.username}`) })
      .then(() => {
        this.running = false;
      })
      .catch((err: Error) => {
        this.running = false;
        const conflict = /409|Conflict|terminated by other getUpdates/i.test(err.message);
        this.detail = conflict
          ? "polling conflict: another instance is using this Telegram bot token"
          : `polling stopped: ${err.message.slice(0, 120)}`;
        console.error(`[telegram:${this.botId}] ${this.detail}`);
      });
  }

  private async onMessage(ctx: Context, tgBotId: number, username: string): Promise<void> {
    const m = ctx.message;
    if (!m || !m.from || m.from.is_bot) return;
    const raw = m.text ?? m.caption ?? "";
    const isDirect = m.chat.type === "private";
    const mentionsBot =
      raw.toLowerCase().includes(`@${username.toLowerCase()}`) || m.reply_to_message?.from?.id === tgBotId;
    const othersTagged = (m.entities ?? m.caption_entities ?? []).some(
      (e) => (e.type === "mention" && raw.slice(e.offset + 1, e.offset + e.length).toLowerCase() !== username.toLowerCase()) || e.type === "text_mention",
    );
    const addressesOthers = !mentionsBot && (othersTagged || (Boolean(m.reply_to_message) && m.reply_to_message?.from?.id !== tgBotId));

    const images: ImageInput[] = [];
    if (m.photo?.length) {
      const largest = m.photo[m.photo.length - 1];
      const file = await ctx.api.getFile(largest.file_id).catch(() => null);
      if (file?.file_path) {
        // The URL embeds the bot token, which is why it is inlined rather than handed to a model.
        const img = await fetchAsDataUrl(`https://api.telegram.org/file/bot${this.token}/${file.file_path}`, {}, { expectMime: "image/jpeg", via: `telegram:${this.botId}` });
        if (img) images.push(img);
      }
    }

    // A clip is only fetched if the bot answers. Bots can't download files over 20 MB from Telegram.
    const videos: VideoInput[] = [];
    const notes: string[] = [];
    const clip = m.video ?? m.video_note ?? m.animation;
    if (clip) {
      const seconds = clip.duration || undefined;
      notes.push(`[sent a video${seconds ? ` (${seconds}s)` : ""}]`);
      videos.push({
        mimeType: "mime_type" in clip ? clip.mime_type : "video/mp4",
        seconds,
        bytes: clip.file_size,
        load: async (max) => {
          if ((clip.file_size ?? 0) > Math.min(max, TELEGRAM_MAX_DOWNLOAD)) return null;
          const file = await ctx.api.getFile(clip.file_id).catch(() => null);
          if (!file?.file_path) return null;
          return fetchBytes(`https://api.telegram.org/file/bot${this.token}/${file.file_path}`, {}, max, `telegram:${this.botId}`);
        },
      });
    }

    // A voice note or audio file: fetched only if the bot answers. In a group you can't @ the bot in a
    // voice note, so replying to one and @-ing the bot ("what does she say?") brings that one along.
    const audios: AudioInput[] = [];
    const addAudio = (a: { file_id: string; duration?: number; file_size?: number }, name: string | undefined, quoted = false) => {
      const seconds = a.duration || undefined;
      const note = quoted ? "[replying to a recording]" : name ? `[sent a file (${name.slice(0, 80)})]` : `[sent a voice message${seconds ? ` (${seconds}s)` : ""}]`;
      notes.push(note);
      audios.push({
        note,
        name,
        quoted,
        seconds,
        bytes: a.file_size,
        load: async (max) => {
          if ((a.file_size ?? 0) > Math.min(max, TELEGRAM_MAX_DOWNLOAD)) return null;
          const file = await ctx.api.getFile(a.file_id).catch(() => null);
          if (!file?.file_path) return null;
          return fetchBytes(`https://api.telegram.org/file/bot${this.token}/${file.file_path}`, {}, max, `telegram:${this.botId}`);
        },
      });
    };
    if (m.voice) addAudio(m.voice, undefined);
    if (m.audio) addAudio(m.audio, m.audio.file_name || m.audio.title || "audio");
    const original = m.reply_to_message;
    if (original?.from?.id !== tgBotId && (isDirect || mentionsBot)) {
      const recording = original?.voice ?? original?.audio;
      if (recording) addAudio(recording, undefined, true);
    }

    // A document (PDF, Word, text): fetched only if the bot answers. Same 20 MB download limit.
    const files: FileInput[] = [];
    // Telegram also fills in `document` for an animation, which is already handled as a video.
    const doc = m.animation ? undefined : m.document;
    if (doc && isAudioFile(doc.file_name, doc.mime_type)) addAudio(doc, doc.file_name || "audio");
    else if (doc) {
      const name = doc.file_name || "file";
      notes.push(`[sent a file (${name.slice(0, 80)})]`);
      if (isReadableDocument(doc.file_name, doc.mime_type)) {
        files.push({
          name,
          mimeType: doc.mime_type,
          bytes: doc.file_size,
          load: async (max) => {
            if ((doc.file_size ?? 0) > Math.min(max, TELEGRAM_MAX_DOWNLOAD)) return null;
            const file = await ctx.api.getFile(doc.file_id).catch(() => null);
            if (!file?.file_path) return null;
            return fetchBytes(`https://api.telegram.org/file/bot${this.token}/${file.file_path}`, {}, max, `telegram:${this.botId}`);
          },
        });
      }
    }

    if (isDirect || mentionsBot) void ctx.replyWithChatAction("typing").catch(() => {});
    const from = m.from;
    const incoming: IncomingMessage = {
      addressesOthers,
      botId: this.botId,
      platform: "telegram",
      roomId: String(m.chat.id),
      roomName: "title" in m.chat ? m.chat.title : undefined,
      userId: String(from.id),
      userName: [from.first_name, from.last_name].filter(Boolean).join(" ") || from.username || "someone",
      text: [raw.replace(new RegExp(`@${username}`, "ig"), "").trim(), ...notes].filter(Boolean).join("\n"),
      images,
      videos,
      audios,
      files,
      isDirect,
      mentionsBot,
      timestamp: m.date * 1000,
      ref: String(m.message_id),
    };
    this.lastByRoom.set(incoming.roomId, { chatId: m.chat.id, messageId: m.message_id });

    const reply = await this.brain.handle(incoming);
    if (reply?.images?.length) await this.sendImages(incoming, reply.images).catch((e) => console.error(`[telegram:${this.botId}] picture failed:`, e?.message ?? e));
    if (reply) await this.replyTo(incoming, reply.text);
    if (reply?.speak) await this.sendVoice(incoming, reply.speak).catch((e) => console.error(`[telegram:${this.botId}] voice failed:`, e?.message ?? e));
  }

  async replyTo(msg: IncomingMessage, text: string): Promise<void> {
    this.require("reply");
    const bot = this.bot;
    if (!bot) throw new Error("telegram adapter is not started");
    const chunks = splitMessage(text, 4000);
    const source = msg.ref ? { messageId: Number(msg.ref) } : this.lastByRoom.get(msg.roomId);
    const chatId = Number(msg.roomId);
    for (const [i, chunk] of chunks.entries()) {
      const extra = i === 0 && source ? { reply_parameters: { message_id: source.messageId } } : {};
      await bot.api.sendMessage(Number.isFinite(chatId) ? chatId : msg.roomId, chunk, extra as any);
    }
  }

  /** Pictures that go with the reply (e.g. a tarot card), as photos under the message they answer. */
  async sendImages(msg: IncomingMessage, images: ReplyImage[]): Promise<void> {
    const bot = this.bot;
    if (!bot) return;
    const chatId = Number(msg.roomId);
    const source = msg.ref ? { messageId: Number(msg.ref) } : this.lastByRoom.get(msg.roomId);
    for (const img of images) {
      await bot.api.sendPhoto(Number.isFinite(chatId) ? chatId : msg.roomId, new InputFile(img.file, img.name), (source
        ? { reply_parameters: { message_id: source.messageId } }
        : {}) as any);
    }
  }

  /** The reply as a Telegram voice note (Ogg/Opus shows as a playable voice bubble). */
  async sendVoice(msg: IncomingMessage, speak: (format: "opus") => Promise<Buffer>): Promise<void> {
    const bot = this.bot;
    if (!bot) return;
    const audio = await speak("opus");
    const chatId = Number(msg.roomId);
    const source = msg.ref ? { messageId: Number(msg.ref) } : this.lastByRoom.get(msg.roomId);
    await bot.api.sendVoice(Number.isFinite(chatId) ? chatId : msg.roomId, new InputFile(audio, "voice.ogg"), (source
      ? { reply_parameters: { message_id: source.messageId } }
      : {}) as any);
  }

  async sendTo(target: ChatTarget, text: string): Promise<void> {
    this.require("send");
    const bot = this.bot;
    if (!bot) throw new Error("telegram adapter is not started");
    const chatId = target.kind === "dm" && target.userId ? Number(target.userId) : Number(target.id);
    const peer = Number.isFinite(chatId) ? chatId : target.kind === "dm" ? target.userId : target.id;
    for (const chunk of splitMessage(text, 4000)) await bot.api.sendMessage(peer as any, chunk);
  }

  /** The Bot API can't read history; say so instead of pretending the room is empty. */
  async fetchHistory(_target: ChatTarget, _limit: number): Promise<HistoryMessage[]> {
    this.require("history");
    return [];
  }

  async stop(): Promise<void> {
    await this.bot?.stop();
    this.bot = null;
    this.running = false;
    this.detail = "stopped";
  }

  status() {
    return { running: this.running, detail: this.detail };
  }
}
