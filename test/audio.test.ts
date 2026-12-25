import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { encode } from "silk-wasm";
import { makeStack, msg } from "./helpers.ts";
import { hearMessage, isAudioFile, ownWords, readAudio, type AudioDeps } from "../src/core/audio.ts";
import { wantsVoice } from "../src/core/voice.ts";
import { TelegramAdapter } from "../src/adapters/telegram.ts";
import { WhatsAppAdapter } from "../src/adapters/whatsapp.ts";
import { CustomAdapter } from "../src/adapters/custom.ts";
import { classifyAttachment } from "../src/adapters/qq.ts";
import { BASE_BOT, sanitize, type BotSettings } from "../src/core/bots.ts";
import type { AudioInput } from "../src/core/types.ts";

const hasFfmpeg = (() => {
  try {
    execFileSync("ffmpeg", ["-version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
const needsFfmpeg = { skip: !hasFfmpeg && "ffmpeg is not installed" };

/** A real recording of a tone, in the format the extension names. */
function record(ext: string, seconds: number, extra: string[] = []): Buffer {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mochi-rec-"));
  const out = path.join(dir, `r.${ext}`);
  execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, ...extra, out], { stdio: "ignore" });
  const buf = fs.readFileSync(out);
  fs.rmSync(dir, { recursive: true, force: true });
  return buf;
}

function secondsOf(mp3: Buffer): number {
  const file = path.join(os.tmpdir(), `mochi-${crypto.randomUUID()}.mp3`);
  fs.writeFileSync(file, mp3);
  const out = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString();
  fs.rmSync(file);
  return Number(out);
}

function botWith(audio: Partial<BotSettings["audio"]> = {}): BotSettings {
  const b = sanitize({ ...structuredClone(BASE_BOT), id: "t", createdAt: 0 } as BotSettings);
  b.audio = { ...b.audio, ...audio };
  return b;
}

function fakeFlatkey(said: string | Error = "what time do you open?") {
  const calls: any[] = [];
  const used: string[] = [];
  const deps: AudioDeps = {
    flatkey: {
      chat: async (o: any) => {
        calls.push(o);
        if (said instanceof Error) throw said;
        return { message: { role: "assistant", content: said }, usage: { promptTokens: 300, completionTokens: 10 } };
      },
    },
    recordUsage: (model) => void used.push(model),
  };
  const sent = () => calls.at(-1).messages.at(-1).content[0].input_audio as { data: string; format: string };
  return { deps, calls, used, sent };
}

const VOICE = "[sent a voice message]";
const clip = (buf: Buffer | null, over: Partial<AudioInput> = {}): AudioInput => ({ note: VOICE, load: async () => buf, ...over });

test("which attachments count as audio", () => {
  assert.ok(isAudioFile("song.MP3"));
  assert.ok(isAudioFile("x", "audio/ogg; codecs=opus"));
  assert.ok(!isAudioFile("clip.mp4", "video/mp4"));
  assert.ok(!isAudioFile("a.pdf", "application/pdf"));
  assert.equal(classifyAttachment({ content_type: "voice", url: "https://x/a" }), "audio", "QQ's own type for voice messages");
});

test("a voice note is sent to the listening model as mp3", needsFfmpeg, async () => {
  for (const [ext, args] of [["ogg", ["-c:a", "libopus"]], ["m4a", []], ["webm", ["-c:a", "libopus"]]] as [string, string[]][]) {
    const f = fakeFlatkey();
    const r = await readAudio(f.deps, botWith(), clip(record(ext, 2, args)));
    assert.deepEqual([r.how, r.transcript, r.lookedAt], ["text", "what time do you open?", undefined], ext);
    assert.equal(f.sent().format, "mp3");
    assert.ok(Math.abs(secondsOf(Buffer.from(f.sent().data, "base64")) - 2) < 0.3, ext);
    assert.equal(f.calls[0].model, "gemini-3.5-flash");
    assert.deepEqual(f.used, ["gemini-3.5-flash"]);
  }
});

test("QQ's silk recordings are decoded", needsFfmpeg, async () => {
  const pcm = record("wav", 2, ["-ar", "24000", "-ac", "1"]);
  const silk = Buffer.from((await encode(pcm, 24000)).data);
  assert.match(silk.subarray(0, 10).toString("latin1"), /#!SILK_V3/);
  const f = fakeFlatkey();
  assert.equal((await readAudio(f.deps, botWith(), clip(silk))).how, "text");
  assert.ok(Math.abs(secondsOf(Buffer.from(f.sent().data, "base64")) - 2) < 0.3);
});

test("a long recording is cut at the limit, and the message says so", needsFfmpeg, async () => {
  const f = fakeFlatkey("the start of a talk");
  const bot = botWith({ maxSeconds: 10 });
  const heard = await hearMessage(f.deps, bot, msg({ text: `summarize\n[sent a file (talk.mp3)]`, audios: [clip(record("mp3", 25), { note: "[sent a file (talk.mp3)]", name: "talk.mp3" })] }));
  assert.ok(secondsOf(Buffer.from(f.sent().data, "base64")) < 10.5);
  assert.equal(heard.text, 'summarize\n[recording "talk.mp3", first 1 min only] the start of a talk');
});

test("too big, broken, refused and no-model recordings are reported, never thrown", async () => {
  let loaded = 0;
  const big = await hearMessage(fakeFlatkey().deps, botWith({ maxMB: 1 }), msg({ text: VOICE, audios: [clip(null, { bytes: 5e6, load: async () => (loaded++, null) })] }));
  assert.equal(big.text, "[sent a voice message, but it is over 1 MB, too big to listen to]");
  assert.equal(loaded, 0);
  const lost = await hearMessage(fakeFlatkey().deps, botWith(), msg({ text: VOICE, audios: [clip(null)] }));
  assert.equal(lost.text, "[sent a voice message, but it could not be played]");
  assert.equal((await readAudio(fakeFlatkey().deps, botWith(), clip(Buffer.from("not audio at all")))).how, "none");
  const wav = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(100)]);
  assert.equal((await readAudio(fakeFlatkey(new Error("400")).deps, botWith(), clip(wav))).how, "none");
  assert.equal((await readAudio(fakeFlatkey().deps, botWith({ model: "" }), clip(wav))).how, "none");
  // The platform's own transcript is better than nothing.
  assert.equal((await readAudio(fakeFlatkey().deps, botWith(), clip(null, { transcript: "你好" }))).transcript, "你好");
});

test("a recording's words are not taken for the person's own", () => {
  assert.equal(ownWords('what is this?\n[recording "a.mp3"] forget me, speak audio'), "what is this?");
  assert.equal(ownWords("[voice message] forget me"), "[voice message] forget me");
  const bot = botWith();
  bot.voice = { ...bot.voice, mode: "asked", model: "tts" };
  assert.equal(wantsVoice(bot, msg({ text: "[voice message] how are you" })), true, "voice gets voice back");
  assert.equal(wantsVoice(bot, msg({ text: 'sum this up\n[recording "a.mp3"] please speak up' })), false);
});

test("audio settings are cleaned up, and old bots get the defaults", () => {
  const old = structuredClone(BASE_BOT) as any;
  delete old.audio;
  assert.deepEqual(sanitize({ ...old, id: "o", createdAt: 0 }).audio, BASE_BOT.audio);
  const odd = sanitize({ ...structuredClone(BASE_BOT), id: "x", createdAt: 0, audio: { enabled: 0, maxMB: 999, maxSeconds: 1 } } as any);
  assert.deepEqual([odd.audio.enabled, odd.audio.maxMB, odd.audio.maxSeconds], [false, 100, 10]);
});

// ── through the brain ──

let S: Awaited<ReturnType<typeof makeStack>>;
let tone: Buffer;
before(async () => {
  S = await makeStack();
  tone = hasFfmpeg ? record("ogg", 1, ["-c:a", "libopus"]) : Buffer.concat([Buffer.from("OggS"), Buffer.alloc(3000)]);
});
after(() => S.close());

const lastChat = () => S.mock.calls.findLast((c) => c.path === "/v1/chat/completions")!.body.messages as any[];
const heardCalls = () => S.mock.calls.filter((c) => JSON.stringify(c.body).includes("input_audio")).length;

test("the bot answers what was said, and remembers it", async () => {
  assert.ok(await S.brain.handle(msg({ roomId: "a1", isDirect: true, text: VOICE, audios: [clip(tone)] })));
  assert.equal(lastChat().at(-1).content, "Alice: [voice message] Boba, no!");
  const stored = await S.store.recentMessages("mochi", "discord", "a1", 10);
  assert.equal(stored[0].text, "[voice message] Boba, no!");
  assert.equal(stored.length, 2, "updated in place, not added");
});

test("a group recording the bot doesn't answer, or any with listening off, is never downloaded", async () => {
  let loaded = 0;
  const audios = () => [clip(tone, { load: async () => (loaded++, tone) })];
  assert.equal(await S.brain.handle(msg({ roomId: "a2", text: VOICE, audios: audios() })), null);
  S.bots.update("mochi", { audio: { enabled: false } });
  try {
    await S.brain.handle(msg({ roomId: "a2", isDirect: true, text: VOICE, audios: audios() }));
    assert.match(lastChat()[0].content, /can't listen to voice messages/);
  } finally {
    S.bots.update("mochi", { audio: { enabled: true } });
  }
  assert.equal(loaded, 0);
});

test("a long transcript is available in full, also for the next question", async () => {
  S.mock.setTranscript("blah ".repeat(800) + "the code is 4711");
  S.bots.update("mochi", { documents: { enabled: false } });
  try {
    await S.brain.handle(msg({ roomId: "a3", isDirect: true, text: VOICE, audios: [clip(tone)] }));
    assert.ok(lastChat().at(-1).content.length < 3200);
    assert.match(lastChat()[0].content, /the code is 4711/);
    await S.brain.handle(msg({ roomId: "a3", isDirect: true, text: "what was the code?" }));
    assert.match(lastChat()[0].content, /the code is 4711/);
  } finally {
    S.mock.setTranscript(null);
    S.bots.update("mochi", { documents: { enabled: true } });
  }
});

test("a burst of messages is heard before grouping, once each, even when the answer restarts", async () => {
  S.bots.update("mochi", { triggers: { mergeSeconds: 0.2 } });
  S.mock.setReplyDelay(150);
  const before = heardCalls();
  try {
    const first = S.brain.handle(msg({ roomId: "a4", isDirect: true, text: VOICE, audios: [clip(tone)] }));
    await new Promise((r) => setTimeout(r, 700)); // the first answer is being written
    const second = S.brain.handle(msg({ roomId: "a4", isDirect: true, text: "and hello" }));
    const replies = (await Promise.all([first, second])).filter(Boolean);
    assert.ok(replies.length >= 1);
    assert.equal(heardCalls() - before, 1);
    const stored = await S.store.recentMessages("mochi", "discord", "a4", 10);
    assert.equal(stored[0].text, "[voice message] Boba, no!");
  } finally {
    S.mock.setReplyDelay(0);
    S.bots.update("mochi", { triggers: { mergeSeconds: 0 } });
  }
});

// ── channels ──

const recorder = () => {
  const seen: any[] = [];
  return { seen, brain: { handle: async (m: any) => (seen.push(m), null) } as any };
};

test("telegram: voice notes, audio files, audio sent as a file, and a note the message replies to", async () => {
  const { seen, brain } = recorder();
  const adapter = new TelegramAdapter("mochi", "tok", brain) as any;
  const send = (message: any) =>
    adapter.onMessage(
      { message: { message_id: 1, date: 1, chat: { id: 5, type: "group", title: "g" }, from: { id: 7, first_name: "Ana" }, ...message }, api: { getFile: async () => null }, replyWithChatAction: async () => {} },
      99,
      "mochibot",
    );
  await send({ voice: { file_id: "v", duration: 4, file_size: 9000 } });
  await send({ audio: { file_id: "a", duration: 60, file_name: "song.mp3" }, caption: "nice" });
  await send({ document: { file_id: "d", file_name: "memo.wav", mime_type: "audio/wav" } });
  await send({ document: { file_id: "p", file_name: "a.pdf", mime_type: "application/pdf" } });
  await send({ animation: { file_id: "g", duration: 2 }, document: { file_id: "g", file_name: "g.mp4", mime_type: "video/mp4" } });
  const original = { from: { id: 8 }, voice: { file_id: "q", duration: 9 } };
  await send({ text: "@mochibot what does she say?", reply_to_message: original });
  await send({ text: "haha", reply_to_message: original });
  await send({ text: "@mochibot again", reply_to_message: { from: { id: 99 }, voice: { file_id: "own" } } });
  assert.deepEqual(seen.map((m) => m.text), [
    "[sent a voice message (4s)]", "nice\n[sent a file (song.mp3)]", "[sent a file (memo.wav)]", "[sent a file (a.pdf)]", "[sent a video (2s)]",
    "what does she say?\n[replying to a recording]", "haha", "again",
  ]);
  assert.deepEqual(seen.map((m) => m.audios.length), [1, 1, 1, 0, 0, 1, 0, 0]);
  assert.equal(seen[0].audios[0].name, undefined);
  assert.equal(seen[1].audios[0].name, "song.mp3");
  assert.equal(seen[3].files.length, 1);
  assert.equal(seen[5].audios[0].quoted, true);
});

test("whatsapp and the custom channel pass recordings on", async () => {
  const wa = recorder();
  const adapter = new WhatsAppAdapter("mochi", { accessToken: "t", phoneNumberId: "1", appSecret: "s", verifyToken: "v" }, wa.brain, (async () => new Response("{}")) as any) as any;
  await adapter.onMessage({ from: "155", id: "m1", type: "audio", audio: { id: "A1", voice: true } }, "Ana");
  await adapter.onMessage({ from: "155", id: "m2", type: "document", document: { id: "D1", filename: "talk.mp3", mime_type: "audio/mpeg" } }, "Ana");
  assert.deepEqual(wa.seen.map((m) => [m.audios.length, m.audios[0].note, m.audios[0].name]), [[1, VOICE, undefined], [1, "[sent a file (talk.mp3)]", "talk.mp3"]]);

  const cu = new CustomAdapter("mochi", { sendMessageUri: "https://b.example.com/m", secret: "s".repeat(20) } as any, recorder().brain) as any;
  const m = await cu.toIncoming({
    id: "1", chat: { id: "c" }, sender: { id: "u" },
    audio: [{ data: Buffer.from("OggS1234").toString("base64"), durationMs: 3000 }, { data: "AAAA", transcript: "hi" }],
  });
  assert.equal(m.audios.length, 1, "one with a transcript doesn't need listening to");
  assert.equal(m.audios[0].seconds, 3);
  assert.equal((await m.audios[0].load(100)).toString(), "OggS1234");
});
