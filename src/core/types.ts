export type Platform = "discord" | "telegram" | "slack" | "qq" | "line" | "whatsapp" | "custom" | "web";

/** An image attached to a message. `url` is either a public https URL or a data: URL. */
export interface ImageInput {
  url: string;
  mimeType?: string;
}

/**
 * A video attached to a message. Either the bytes are already here (`url` is a data: URL) or `load`
 * fetches them on demand. What the platform says about the clip lets the brain refuse a huge one
 * without downloading it.
 */
export interface VideoInput {
  /** A data: URL, when the channel already has the clip. */
  url?: string;
  /** Downloads the clip. Stops and returns null past maxBytes, or when it can't be fetched. */
  load?: (maxBytes: number) => Promise<Buffer | null>;
  mimeType?: string;
  /** Length in seconds, if the platform said. */
  seconds?: number;
  /** Size in bytes, if the platform said. */
  bytes?: number;
}

/**
 * A voice message or audio file. Like a video, it is only downloaded when the bot answers; what is
 * said in it then replaces `note` in the message text (core/audio.ts).
 */
export interface AudioInput {
  /** The placeholder for this recording in the message text, e.g. "[sent a voice message]". */
  note: string;
  /** Downloads the recording. Returns null past maxBytes, or when it can't be fetched. */
  load: (maxBytes: number) => Promise<Buffer | null>;
  /** File name, for an audio file. Leave out for a voice message: that is the person talking to the bot. */
  name?: string;
  /** It belongs to the message this one replies to, not to this one. */
  quoted?: boolean;
  /** The platform's own transcript, used when the recording can't be heard. */
  transcript?: string;
  /** Length in seconds, if the platform said. */
  seconds?: number;
  /** Size in bytes, if the platform said. */
  bytes?: number;
}

/**
 * A document attached to a message (PDF, Word, text). Like a video, it is only downloaded when the
 * bot answers (core/documents.ts).
 */
export interface FileInput {
  /** File name as the sender gave it, e.g. "invoice.pdf". Picks the parser with mimeType. */
  name: string;
  /** A data: URL, when the channel already has the file. */
  url?: string;
  /** Downloads the file. Returns null past maxBytes, or when it can't be fetched. */
  load?: (maxBytes: number) => Promise<Buffer | null>;
  mimeType?: string;
  /** Size in bytes, if the platform said. */
  bytes?: number;
}

/** A platform-agnostic incoming chat message. Every adapter converts to this shape. */
export interface IncomingMessage {
  /** Which of your bots received this message. */
  botId: string;
  platform: Platform;
  roomId: string;
  roomName?: string;
  userId: string;
  userName: string;
  text: string;
  images: ImageInput[];
  /**
   * Video clips. Nothing is downloaded until the bot decides to answer: the brain then loads the
   * clip and has a video model watch it, or falls back to stills plus a transcript (core/video.ts).
   */
  videos?: VideoInput[];
  /** Voice messages and audio files, turned into text when the bot answers. */
  audios?: AudioInput[];
  /** Documents the bot can read (PDF, Word, text). Other files only get a note in the text. */
  files?: FileInput[];
  isDirect: boolean;
  /** The bot was @mentioned or the message replies to the bot. */
  mentionsBot: boolean;
  /**
   * The message is aimed at someone else: it @-mentions or replies to another person (and not the bot).
   * The bot doesn't treat it as part of its own conversation. Set by channels that can tell.
   */
  addressesOthers?: boolean;
  timestamp?: number;
  /**
   * Platform id of this exact message, so a channel can quote/reply to it later.
   * (A per-room "last message" is not enough: two events can be in flight at once.)
   */
  ref?: string;
}

export interface BotReply {
  text: string;
  usedSearch: boolean;
  usedVision: boolean;
  /** Knowledge base documents the answer drew on. */
  usedKnowledge?: { docId: number; title: string }[];
  /** The answer changed something outside the chat (e.g. scheduled a message), so it must not be thrown away. */
  acted?: boolean;
  /**
   * Set when this reply should also be spoken. Each channel asks for the audio format it can carry;
   * nothing is generated until it does, and a failure leaves the text reply standing.
   */
  speak?: (format: "mp3" | "opus" | "pcm") => Promise<Buffer>;
  /** Pictures sent with the reply (JPEG files on disk), e.g. a tarot card. Channels send them before the text. */
  images?: ReplyImage[];
}

export interface ReplyImage {
  /** Absolute path of the JPEG on disk. */
  file: string;
  /** Public URL of the same file, for channels that only take links (LINE). Empty when the server has no public address. */
  url: string;
  /** File name, e.g. "major-17-star.jpg". */
  name: string;
}

/** The channel contract lives in channel.ts; this alias keeps older imports working. */
export type { ChannelAdapter, PlatformAdapter, ChannelCapability, ChatTarget, HistoryMessage } from "./channel.ts";
