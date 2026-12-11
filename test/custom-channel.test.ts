import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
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
  assert.deepEqual(await adapter.handleWebhook(...signed({ type: "ping" })), { ok: true, version: 1, bot: "mochi" });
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
  assert.deepEqual(body, { version: 1, botId: "mochi", type: "message", chat: { id: "room-7", kind: "group", userId: "u-1" }, text: "Refunds take 3 days", replyTo: "m1" });
});

test("sync: the reply comes back in the response and nothing is posted", async () => {
  const b = bridge();
  const adapter = new CustomAdapter("mochi", config(), brain("sync answer"), b.http);
  const res = await adapter.handleWebhook(...signed(message({ replyMode: "sync", chat: { id: "dm-1" } })));
  assert.deepEqual(res, { ok: true, reply: { text: "sync answer", images: [] } });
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
