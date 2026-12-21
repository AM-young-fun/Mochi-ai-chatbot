import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { CustomAdapter, signCustom, type CustomChannelConfig } from "../src/adapters/custom.ts";
import { CAPABILITY_MATRIX, createChannelAdapter } from "../src/channels/factory.ts";

/**
 * The custom channel is a protocol, so these tests pin the protocol: signatures both ways, the message envelope,
 * async vs sync replies, login + Bearer token renewal, and images.
 */

const SECRET = "s3cret-s3cret-s3cret";
const config = (over: Partial<CustomChannelConfig> = {}): CustomChannelConfig => ({
  sendMessageUri: "https://bridge.example.com/mochi/message",
  sendImageUri: "https://bridge.example.com/mochi/image",
  sendAudioUri: "https://bridge.example.com/mochi/audio",
  sendVideoUri: "https://bridge.example.com/mochi/video",
  secret: SECRET,
  ...over,
});

const brain = (replyText: string | null = "hi from Mochi", seen: any[] = [], images: any[] = []) =>
  ({
    publicUrl: "",
    handle: async (m: any) => {
      seen.push(m);
      return replyText === null ? null : { text: replyText, usedSearch: false, usedVision: false, images };
    },
  }) as any;

function signed(payload: unknown, ts = Date.now()) {
  const body = JSON.stringify(payload);
  return [body, signCustom(SECRET, String(ts), body), String(ts)] as const;
}

const message = (over: Record<string, unknown> = {}) => ({
  type: "message",
  id: "m1",
  chat: { id: "room-7", kind: "group", name: "Support" },
  sender: { id: "u-1", name: "Ana" },
  text: "@Mochi how do refunds work?",
  mentionsBot: true,
  ...over,
});

/** A fake bridge: records requests, checks Mochi's signature, optional login and 401 behaviour. */
function bridge(opts: { token?: string; rejectTokenOnce?: boolean } = {}) {
  const calls: { url: string; body: any; auth?: string; sigOk: boolean }[] = [];
  let logins = 0;
  let rejected = false;
  const http = (async (url: any, init: any) => {
    const h = init.headers as Record<string, string>;
    const sigOk = h["x-mochi-signature"] === signCustom(SECRET, h["x-mochi-timestamp"], init.body);
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), body, auth: h.authorization, sigOk });
    if (body.type === "login") {
      logins++;
      return Response.json({ ok: true, token: `${opts.token ?? "tok"}-${logins}`, expiresIn: 3600, account: { name: "HelpDesk bot" } });
    }
    if (opts.rejectTokenOnce && !rejected) {
      rejected = true;
      return new Response("expired", { status: 401 });
    }
    return Response.json({ ok: true });
  }) as typeof fetch;
  return { calls, http, logins: () => logins };
}

test("the capability matrix matches what the custom adapter declares", () => {
  const adapter = createChannelAdapter("mochi", { platform: "custom", ...config() }, brain());
  assert.equal(adapter.platform, "custom");
  assert.deepEqual([...adapter.capabilities].sort(), CAPABILITY_MATRIX.custom.slice().sort());
});

test("callbacks without a valid, fresh signature are refused with 401", async () => {
  const seen: any[] = [];
  const adapter = new CustomAdapter("mochi", config(), brain("x", seen), bridge().http);
  const [body, sig, ts] = signed(message());
  const status = async (p: Promise<unknown>) => p.then(() => 200, (e) => e.status);
  assert.equal(await status(adapter.handleWebhook(body)), 401, "unsigned");
  assert.equal(await status(adapter.handleWebhook(body, signCustom("wrong-secret-0000", ts, body), ts)), 401, "wrong secret");
  assert.equal(await status(adapter.handleWebhook(`${body} `, sig, ts)), 401, "body changed after signing");
  const old = signed(message(), Date.now() - 10 * 60_000);
  assert.equal(await status(adapter.handleWebhook(...old)), 401, "replayed old request");
  await adapter.drain();
  assert.equal(seen.length, 0);
});

test("ping answers with the protocol version; bad envelopes get 400", async () => {
  const adapter = new CustomAdapter("mochi", config(), brain(), bridge().http);
  assert.deepEqual(await adapter.handleWebhook(...signed({ type: "ping" })), { ok: true, version: 2, bot: "mochi" });
  await assert.rejects(() => adapter.handleWebhook(...signed({ type: "reaction" })), (e: any) => e.status === 400);
  await assert.rejects(() => adapter.handleWebhook(...signed({ type: "message", id: "x" })), (e: any) => e.status === 400);
});

test("async: accepted at once, reply posted signed to the send message URI with chat and replyTo", async () => {
  const b = bridge();
  const seen: any[] = [];
  const adapter = new CustomAdapter("mochi", config(), brain("Refunds take 3 days", seen), b.http);
  assert.deepEqual(await adapter.handleWebhook(...signed(message())), { ok: true, accepted: true });
  await adapter.drain();
  assert.equal(seen[0].platform, "custom");
  assert.equal(seen[0].roomId, "room-7");
  assert.equal(seen[0].isDirect, false);
  assert.equal(seen[0].mentionsBot, true);
  assert.equal(seen[0].userName, "Ana");
  assert.equal(b.calls.length, 1);
  const { url, body, sigOk } = b.calls[0];
  assert.equal(url, "https://bridge.example.com/mochi/message");
  assert.ok(sigOk, "Mochi signs what it sends");
  assert.deepEqual(body, { version: 2, botId: "mochi", type: "message", chat: { id: "room-7", kind: "group", userId: "u-1" }, text: "Refunds take 3 days", replyTo: "m1" });
});

test("sync: the reply comes back in the response and nothing is posted", async () => {
  const b = bridge();
  const adapter = new CustomAdapter("mochi", config(), brain("sync answer"), b.http);
  const res = await adapter.handleWebhook(...signed(message({ replyMode: "sync", chat: { id: "dm-1" } })));
  assert.deepEqual(res, { ok: true, reply: { text: "sync answer", images: [], audio: [] } });
  assert.equal(b.calls.length, 0);

  const quiet = new CustomAdapter("mochi", config(), brain(null), b.http);
  assert.deepEqual(await quiet.handleWebhook(...signed(message({ id: "m2", replyMode: "sync" }))), { ok: true, reply: null });
});

test("a retried message id is answered once", async () => {
  const seen: any[] = [];
  const adapter = new CustomAdapter("mochi", config(), brain("once", seen), bridge().http);
  await adapter.handleWebhook(...signed(message()));
  assert.deepEqual(await adapter.handleWebhook(...signed(message())), { ok: true, duplicate: true });
  await adapter.drain();
  assert.equal(seen.length, 1);
});

test("login: token goes out as Bearer, and a 401 triggers one fresh login and a retry", async () => {
  const b = bridge({ rejectTokenOnce: true });
  const adapter = new CustomAdapter("mochi", config({ loginUri: "https://bridge.example.com/mochi/login" }), brain(), b.http, "https://mochi.example.com/webhook/custom/mochi");
  await adapter.start();
  assert.match(adapter.status().detail ?? "", /HelpDesk bot/);
  assert.equal(b.calls[0].body.type, "login");
  assert.equal(b.calls[0].body.callbackUrl, "https://mochi.example.com/webhook/custom/mochi");
  assert.equal(b.calls[0].auth, undefined, "login itself carries no token");

  await adapter.sendTo({ kind: "dm", id: "dm-1", userId: "dm-1" }, "scheduled hello");
  const sends = b.calls.filter((c) => c.body.type === "message");
  assert.equal(sends.length, 2, "retried after 401");
  assert.equal(sends[0].auth, "Bearer tok-1");
  assert.equal(sends[1].auth, "Bearer tok-2");
  assert.equal(b.logins(), 2);
  assert.deepEqual(sends[1].body.chat, { id: "dm-1", kind: "dm", userId: "dm-1" });
});

test("a refused login stops the channel from starting", async () => {
  const http = (async () => Response.json({ ok: false, error: "unknown bot" })) as typeof fetch;
  const adapter = new CustomAdapter("mochi", config({ loginUri: "https://bridge.example.com/login" }), brain(), http);
  await assert.rejects(() => adapter.start(), /unknown bot/);
});

test("images: inbound base64 must really be an image; outbound pictures go to the image URI first", async () => {
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mochi-custom-"));
  const file = path.join(dir, "card.jpg");
  fs.writeFileSync(file, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]));
  try {
    const b = bridge();
    const seen: any[] = [];
    const adapter = new CustomAdapter("mochi", config(), brain("your card", seen, [{ file, url: "", name: "card.jpg" }]), b.http);
    await adapter.handleWebhook(...signed(message({ images: [{ data: png.toString("base64") }, { data: Buffer.from("<html>").toString("base64") }] })));
    await adapter.drain();
    assert.equal(seen[0].images.length, 1);
    assert.match(seen[0].images[0].url, /^data:image\/png;base64,/);
    assert.match(seen[0].text, /could not be read/);
    assert.deepEqual(b.calls.map((c) => c.body.type), ["image", "message"]);
    assert.equal(b.calls[0].url, "https://bridge.example.com/mochi/image");
    assert.equal(b.calls[0].body.image.mimeType, "image/jpeg");
    assert.equal(Buffer.from(b.calls[0].body.image.data, "base64").length, 12);

    const textOnly = bridge();
    const noImageUri = new CustomAdapter("mochi", config({ sendImageUri: undefined }), brain("t", [], [{ file, url: "", name: "card.jpg" }]), textOnly.http);
    await noImageUri.handleWebhook(...signed(message({ id: "m9" })));
    await noImageUri.drain();
    assert.deepEqual(textOnly.calls.map((c) => c.body.type), ["message"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const MP3 = Buffer.from("ID3-fake-mp3-bytes");
const speakingBrain = (seen: any[] = []) =>
  ({
    publicUrl: "",
    handle: async (m: any) => {
      seen.push(m);
      return { text: "spoken answer", usedSearch: false, usedVision: false, speak: async (format: string) => (format === "mp3" ? MP3 : Buffer.alloc(0)) };
    },
  }) as any;

test("audio and video in a callback reach the model as transcript and notes", async () => {
  const seen: any[] = [];
  const adapter = new CustomAdapter("mochi", config(), brain("ok", seen), bridge().http);
  await adapter.handleWebhook(
    ...signed(
      message({
        text: "",
        audio: [{ url: "https://cdn.example.com/n.ogg", transcript: "how do refunds work?" }, { mimeType: "audio/ogg", durationMs: 12_000 }],
        video: [{ url: "https://cdn.example.com/c.mp4", mimeType: "video/mp4", caption: "the error I get" }],
      }),
    ),
  );
  await adapter.drain();
  assert.equal(seen[0].text, "[voice message] how do refunds work?\n[sent a voice message (audio/ogg, 12s)]\n[sent a video (video/mp4)] the error I get");
});

test("a video in a callback is handed to the brain to load on demand, inline or by URL", async () => {
  const seen: any[] = [];
  const adapter = new CustomAdapter("mochi", config(), brain("ok", seen), bridge().http);
  const clip = Buffer.from("fake mp4 bytes");
  await adapter.handleWebhook(
    ...signed(message({ video: [{ data: clip.toString("base64"), mimeType: "video/mp4", durationMs: 8000 }, { url: "https://cdn.example.com/c.mp4" }] })),
  );
  await adapter.drain();
  const [inline, linked] = seen[0].videos;
  assert.equal(inline.mimeType, "video/mp4");
  assert.equal(inline.seconds, 8);
  assert.equal(inline.bytes, clip.length);
  assert.deepEqual(await inline.load(1024), clip);
  assert.equal(await inline.load(4), null, "over the cap the brain passes in");
  assert.equal(typeof linked.load, "function");
});

test("documents in a callback are handed to the brain; other files only leave a note", async () => {
  const seen: any[] = [];
  const adapter = new CustomAdapter("mochi", config(), brain("ok", seen), bridge().http);
  const pdf = Buffer.from("%PDF-1.4 fake");
  await adapter.handleWebhook(
    ...signed(message({
      files: [
        { data: pdf.toString("base64"), name: "lease.pdf", caption: "is this ok?" },
        { url: "https://cdn.example.com/notes", mimeType: "text/plain" },
        { url: "https://cdn.example.com/song.mp3", name: "song.mp3" },
      ],
    })),
  );
  await adapter.drain();
  const files = seen[0].files;
  assert.equal(files.length, 2);
  assert.equal(files[0].name, "lease.pdf");
  assert.deepEqual(await files[0].load(1024), pdf);
  assert.equal(files[1].mimeType, "text/plain");
  assert.match(seen[0].text, /\[sent a file \(lease\.pdf\)\] is this ok\?\n\[sent a file \(text\/plain\)\]\n\[sent a file \(song\.mp3\)\]/);
});

test("voice replies: async posts mp3 to the audio URI after the text; sync returns it inline", async () => {
  const b = bridge();
  const adapter = new CustomAdapter("mochi", config(), speakingBrain(), b.http);
  await adapter.handleWebhook(...signed(message()));
  await adapter.drain();
  assert.deepEqual(b.calls.map((c) => c.body.type), ["message", "audio"]);
  const audio = b.calls[1];
  assert.equal(audio.url, "https://bridge.example.com/mochi/audio");
  assert.ok(audio.sigOk);
  assert.deepEqual(audio.body.audio, { name: "voice.mp3", mimeType: "audio/mpeg", data: MP3.toString("base64"), voice: true });
  assert.equal(audio.body.replyTo, "m1");

  const res: any = await adapter.handleWebhook(...signed(message({ id: "m2", replyMode: "sync" })));
  assert.equal(res.reply.audio[0].data, MP3.toString("base64"));

  const noAudioUri = bridge();
  const textOnly = new CustomAdapter("mochi", config({ sendAudioUri: undefined }), speakingBrain(), noAudioUri.http);
  await textOnly.handleWebhook(...signed(message({ id: "m3" })));
  await textOnly.drain();
  assert.deepEqual(noAudioUri.calls.map((c) => c.body.type), ["message"], "no audio URI: text only");
});

test("sendVideo posts the shared file shape to the video URI, and needs the URI", async () => {
  const b = bridge();
  const adapter = new CustomAdapter("mochi", config(), brain(), b.http);
  await adapter.sendVideo({ kind: "dm", id: "dm-1", userId: "dm-1" }, { name: "clip.mp4", mimeType: "video/mp4", data: Buffer.from("mp4"), url: "https://x/clip.mp4" });
  assert.equal(b.calls[0].url, "https://bridge.example.com/mochi/video");
  assert.deepEqual(b.calls[0].body, {
    version: 2,
    botId: "mochi",
    type: "video",
    chat: { id: "dm-1", kind: "dm", userId: "dm-1" },
    video: { name: "clip.mp4", mimeType: "video/mp4", data: Buffer.from("mp4").toString("base64"), url: "https://x/clip.mp4" },
  });
  const none = new CustomAdapter("mochi", config({ sendVideoUri: undefined }), brain(), b.http);
  await assert.rejects(() => none.sendVideo({ kind: "dm", id: "x" }, { name: "a.mp4", mimeType: "video/mp4", data: Buffer.from("a") }), /send video URI/);
});

test("group members: numeric ids, readable mentions, quotes, and two people with one name stay apart", async () => {
  const seen: any[] = [];
  const adapter = new CustomAdapter("mochi", config(), brain(null, seen), bridge().http);
  // Numeric ids (common from bridges) are kept as strings, never crash.
  await adapter.handleWebhook(
    ...signed({
      type: "message",
      id: 10045,
      chat: { id: 889900, kind: "group", name: "Weekend hikers" },
      sender: { id: 1001, name: "Ana" },
      text: "@2002 are you coming saturday?",
      mentions: [{ id: 2002, name: "Ben" }],
      quote: { id: 10031, senderId: 2002, senderName: "Ben", text: "anyone up for a hike?" },
    }),
  );
  await adapter.drain();
  const ana = seen[0];
  assert.equal(ana.roomId, "889900");
  assert.equal(ana.userId, "1001");
  assert.equal(ana.ref, "10045");
  assert.equal(ana.text, '[replying to Ben: "anyone up for a hike?"]\n@Ben are you coming saturday?');
  assert.equal(ana.addressesOthers, true, "talking to Ben, not the bot");
  assert.equal(ana.mentionsBot, false);

  // Mentioning the bot (isSelf) or quoting the bot means it is addressed.
  await adapter.handleWebhook(...signed(message({ id: "m-self", chat: { id: "g", kind: "group" }, mentionsBot: undefined, text: "@mochi-bot hi", mentions: [{ id: "mochi-bot", isSelf: true }] })));
  await adapter.handleWebhook(...signed(message({ id: "m-quote", chat: { id: "g", kind: "group" }, mentionsBot: undefined, text: "really?", quote: { isSelf: true, text: "it rains" } })));
  await adapter.drain();
  assert.equal(seen[1].mentionsBot, true);
  assert.equal(seen[1].addressesOthers, false);
  assert.equal(seen[2].mentionsBot, true);
  assert.match(seen[2].text, /^\[replying to you: "it rains"\]/);

  // Two different people named "Alex" in one group get told apart; the same person keeps a stable name.
  const alex = (id: string, n: string) => signed(message({ id: n, chat: { id: "g2", kind: "group" }, sender: { id, name: "Alex" } }));
  await adapter.handleWebhook(...alex("alex-one-111111", "a1"));
  await adapter.handleWebhook(...alex("alex-two-222222", "a2"));
  await adapter.handleWebhook(...alex("alex-one-111111", "a3"));
  await adapter.drain();
  assert.deepEqual(seen.slice(3).map((m) => m.userName), ["Alex", "Alex (#222222)", "Alex"]);

  // No name: the full id, not a 4-character tail two people can share.
  await adapter.handleWebhook(...signed(message({ id: "n1", chat: { id: "g3", kind: "group" }, sender: { id: "wxid_aaaa1234" } })));
  await adapter.handleWebhook(...signed(message({ id: "n2", chat: { id: "g3", kind: "group" }, sender: { id: "wxid_bbbb1234" } })));
  await adapter.drain();
  assert.deepEqual(seen.slice(6).map((m) => m.userName), ["user wxid_aaaa1234", "user wxid_bbbb1234"]);
});

const EXAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "docs", "examples", "custom-channel");
const example = (name: string) => JSON.parse(fs.readFileSync(path.join(EXAMPLES, name), "utf8"));

test("the sample payloads in docs/examples are accepted, and the outbound ones are exactly what Mochi sends", async () => {
  const seen: any[] = [];
  const adapter = new CustomAdapter("mochi", config(), brain(null, seen), bridge().http);
  await adapter.handleWebhook(...signed(example("inbound-image-base64.json")));
  await adapter.handleWebhook(...signed(example("inbound-group-message.json")));
  await adapter.drain();
  assert.match(seen[0].images[0].url, /^data:image\/png;base64,/, "the sample picture is a real PNG");
  assert.equal(seen[0].mentionsBot, true);
  assert.match(seen[1].text, /@Ben are you coming/);

  const b = bridge();
  const replier = new CustomAdapter("mochi", config(), brain(), b.http);
  await replier.replyTo(
    { botId: "mochi", platform: "custom", roomId: "group-42", userId: "u-ana", userName: "Ana", text: "", images: [], isDirect: false, mentionsBot: true, ref: "msg-1002" },
    "It's a soft pink square 🌸",
    [{ file: path.join(EXAMPLES, "sample.png"), url: "https://mochi.example.com/files/sample.png", name: "sample.png" }],
  );
  assert.deepEqual(b.calls[0].body, example("outbound-image.json"));
  assert.deepEqual(b.calls[1].body, example("outbound-message.json"));
});
