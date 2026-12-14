import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { WhatsAppAdapter, type WhatsAppConfig } from "../src/adapters/whatsapp.ts";
import { CAPABILITY_MATRIX, createChannelAdapter } from "../src/channels/factory.ts";

/**
 * WhatsApp Cloud API: the signature is the security boundary, Meta's GET check must only echo the challenge for
 * the right verify token, and replies must go back to the person or the group the message came from.
 */

const CONFIG: WhatsAppConfig = {
  accessToken: "EAA" + "x".repeat(120),
  phoneNumberId: "109876543210",
  appSecret: "0123456789abcdef0123456789abcdef",
  verifyToken: "mochi-verify-1",
};
const OWN = "15550001111";
const sign = (body: string, secret = CONFIG.appSecret) => "sha256=" + crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");

/** Records what the brain was asked and answers with a fixed reply. */
function brain(replyText: string | null = "hello from WhatsApp", extra: Record<string, unknown> = {}) {
  const seen: any[] = [];
  return {
    seen,
    brain: { handle: async (m: any) => (seen.push(m), replyText === null ? null : { text: replyText, usedSearch: false, usedVision: false, ...extra }) } as any,
  };
}

/** A Graph API stand-in: records calls, answers media lookups and uploads. */
function graph() {
  const calls: { url: string; method: string; body: any; auth?: string }[] = [];
  const http = (async (url: any, init: any = {}) => {
    const u = String(url);
    const body = init.body instanceof FormData ? Object.fromEntries([...init.body.keys()].map((k) => [k, init.body.get(k)])) : init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url: u, method: init.method ?? "GET", body, auth: init.headers?.authorization });
    const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { "content-type": "application/json" } });
    if (u.includes(`/${CONFIG.phoneNumberId}?fields=`)) return json({ display_phone_number: "+1 555-000-1111", verified_name: "Mochi" });
    if (u.endsWith("/media")) return json({ id: "UPLOADED1" });
    if (u.endsWith("/MEDIA1")) return json({ url: "https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1", mime_type: "image/jpeg" });
    return json({ messages: [{ id: "wamid.OUT" }] });
  }) as typeof fetch;
  return { calls, http, sends: () => calls.filter((c) => c.url.endsWith("/messages") && c.body?.type) };
}

const delivery = (message: Record<string, unknown>, value: Record<string, unknown> = {}) =>
  JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA1",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: OWN, phone_number_id: CONFIG.phoneNumberId },
              contacts: [{ wa_id: "15551234567", profile: { name: "Ana" } }],
              messages: [{ from: "15551234567", id: "wamid.IN1", timestamp: "1765699200", type: "text", text: { body: "hi there" }, ...message }],
              ...value,
            },
          },
        ],
      },
    ],
  });

async function started(b = brain()) {
  const g = graph();
  const adapter = new WhatsAppAdapter("mochi", CONFIG, b.brain, g.http);
  await adapter.start();
  return { adapter, g, b };
}

test("the capability matrix matches what the WhatsApp adapter declares", () => {
  const adapter = createChannelAdapter("mochi", { platform: "whatsapp", ...CONFIG }, {} as any);
  assert.equal(adapter.platform, "whatsapp");
  assert.deepEqual([...adapter.capabilities].sort(), CAPABILITY_MATRIX.whatsapp.slice().sort());
  assert.equal(adapter.supports("history"), false, "the Cloud API has no history");
});

test("start() checks the token against the phone number ID and shows the number", async () => {
  const { adapter, g } = await started();
  assert.match(adapter.status().detail!, /\+1 555-000-1111 \(Mochi\)/);
  assert.equal(g.calls[0].auth, `Bearer ${CONFIG.accessToken}`);
  assert.match(g.calls[0].url, /graph\.facebook\.com\/v\d+\.0\/109876543210\?/);
});

test("Meta's subscription check only echoes the challenge for the right verify token", () => {
  const adapter = new WhatsAppAdapter("mochi", CONFIG, {} as any);
  assert.equal(adapter.verifySubscription({ "hub.mode": "subscribe", "hub.verify_token": CONFIG.verifyToken, "hub.challenge": "1158201444" }), "1158201444");
  assert.equal(adapter.verifySubscription({ "hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "1" }), null);
  assert.equal(adapter.verifySubscription({ "hub.mode": "unsubscribe", "hub.verify_token": CONFIG.verifyToken, "hub.challenge": "1" }), null);
});

test("an unsigned or mis-signed delivery is rejected and never reaches the brain", async () => {
  const { adapter, b } = await started();
  const body = delivery({});
  await assert.rejects(() => adapter.handleWebhook(body, undefined), /signature/);
  await assert.rejects(() => adapter.handleWebhook(body, sign(body, "f".repeat(32))), /signature/);
  await assert.rejects(() => adapter.handleWebhook(`${body} `, sign(body)), /signature/, "body tampered after signing");
  await adapter.idle();
  assert.equal(b.seen.length, 0);
});

test("a direct text is answered to the sender, with read receipt + typing first", async () => {
  const { adapter, g, b } = await started();
  const body = delivery({});
  await adapter.handleWebhook(body, sign(body));
  await adapter.idle();
  assert.equal(b.seen[0].isDirect, true);
  assert.equal(b.seen[0].userName, "Ana", "profile name from contacts");
  assert.equal(b.seen[0].text, "hi there");
  const typing = g.calls.find((c) => c.body?.status === "read");
  assert.deepEqual(typing?.body.typing_indicator, { type: "text" });
  const [reply] = g.sends();
  assert.equal(reply.body.recipient_type, "individual");
  assert.equal(reply.body.to, "15551234567");
  assert.equal(reply.body.text.body, "hello from WhatsApp");
});

test("Meta's retries of the same message are answered once", async () => {
  const { adapter, g } = await started();
  const body = delivery({});
  await adapter.handleWebhook(body, sign(body));
  await adapter.handleWebhook(body, sign(body));
  await adapter.idle();
  assert.equal(g.sends().length, 1);
});

test("deliveries for another phone number on the same Meta app are ignored", async () => {
  const { adapter, b } = await started();
  const body = delivery({}, { metadata: { display_phone_number: "1999", phone_number_id: "999" } });
  await adapter.handleWebhook(body, sign(body));
  await adapter.idle();
  assert.equal(b.seen.length, 0);
});

test("group messages go back to the group, quoting the message, and know who is addressed", async () => {
  const { adapter, g, b } = await started();
  const plain = delivery({ id: "wamid.G1", group_id: "120363000000000001" });
  const toBot = delivery({ id: "wamid.G2", group_id: "120363000000000001", text: { body: `@${OWN} what's up?` } });
  const replyToBot = delivery({ id: "wamid.G3", group_id: "120363000000000001", context: { from: OWN, id: "wamid.OUT" } });
  const toOther = delivery({ id: "wamid.G4", group_id: "120363000000000001", text: { body: "@15557770000 you there?" } });
  for (const body of [plain, toBot, replyToBot, toOther]) await adapter.handleWebhook(body, sign(body));
  await adapter.idle();
  const byRef = Object.fromEntries(b.seen.map((m) => [m.ref, m]));
  assert.equal(byRef["wamid.G1"].isDirect, false);
  assert.equal(byRef["wamid.G1"].roomId, "120363000000000001");
  assert.equal(byRef["wamid.G1"].userId, "15551234567", "the sender is the participant, not the group");
  assert.equal(byRef["wamid.G1"].mentionsBot, false);
  assert.equal(byRef["wamid.G2"].mentionsBot, true);
  assert.equal(byRef["wamid.G3"].mentionsBot, true);
  assert.equal(byRef["wamid.G4"].mentionsBot, false);
  assert.equal(byRef["wamid.G4"].addressesOthers, true);
  const sent = g.sends().find((c) => c.body.context?.message_id === "wamid.G2");
  assert.ok(sent, "the group reply quotes the message it answers");
  assert.equal(sent!.body.recipient_type, "group");
  assert.equal(sent!.body.to, "120363000000000001");
});

test("an image is downloaded with the token and handed to the vision model with its caption", async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);
  const b = brain();
  const g = graph();
  const http = (async (url: any, init: any) => {
    if (String(url).startsWith("https://lookaside.fbsbx.com/")) {
      assert.equal(init?.headers?.authorization, `Bearer ${CONFIG.accessToken}`);
      return new Response(jpeg, { status: 200, headers: { "content-type": "image/jpeg" } });
    }
    return g.http(url, init);
  }) as typeof fetch;
  const original = globalThis.fetch;
  globalThis.fetch = http; // fetchAsDataUrl uses the global fetch
  try {
    const adapter = new WhatsAppAdapter("mochi", CONFIG, b.brain, http);
    await adapter.start();
    const body = delivery({ type: "image", text: undefined, image: { id: "MEDIA1", mime_type: "image/jpeg", caption: "what is this?" } });
    await adapter.handleWebhook(body, sign(body));
    await adapter.idle();
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(b.seen[0].text, "what is this?");
  assert.equal(b.seen[0].images.length, 1);
  assert.match(b.seen[0].images[0].url, /^data:image\/jpeg;base64,/);
});

test("voice notes, stickers and locations become notes instead of silence", async () => {
  const { adapter, b } = await started();
  const bodies = [
    delivery({ id: "a", type: "audio", text: undefined, audio: { id: "A1" } }),
    delivery({ id: "s", type: "sticker", text: undefined, sticker: { id: "S1" } }),
    delivery({ id: "l", type: "location", text: undefined, location: { name: "Café", latitude: 1, longitude: 2 } }),
  ];
  for (const body of bodies) await adapter.handleWebhook(body, sign(body));
  await adapter.idle();
  const texts = Object.fromEntries(b.seen.map((m) => [m.ref, m.text]));
  assert.match(texts.a, /voice message/);
  assert.match(texts.s, /sticker/);
  assert.match(texts.l, /location: Café/);
});

test("reply pictures are uploaded and sent by media id, before the text", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mochi-wa-"));
  const file = path.join(dir, "major-17-star.jpg");
  fs.writeFileSync(file, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]));
  const { adapter, g } = await started(brain("The Star", { images: [{ file, url: "", name: "major-17-star.jpg" }] }));
  const body = delivery({});
  await adapter.handleWebhook(body, sign(body));
  await adapter.idle();
  const upload = g.calls.find((c) => c.url.endsWith("/media"));
  assert.equal(upload?.body.messaging_product, "whatsapp");
  assert.deepEqual(g.sends().map((c) => c.body.type), ["image", "text"]);
  assert.deepEqual(g.sends()[0].body.image, { id: "UPLOADED1" });
});

test("sendTo reaches a person or a group, and the 24-hour rule is explained in plain words", async () => {
  const { adapter, g } = await started();
  await adapter.sendTo({ kind: "dm", id: "15551234567", userId: "15551234567" }, "ping");
  await adapter.sendTo({ kind: "group", id: "120363000000000001" }, "pong");
  assert.deepEqual(g.sends().map((c) => [c.body.recipient_type, c.body.to]), [["individual", "15551234567"], ["group", "120363000000000001"]]);

  const closed = new WhatsAppAdapter("mochi", CONFIG, {} as any, (async () =>
    new Response(JSON.stringify({ error: { code: 131047, message: "Re-engagement message" } }), { status: 400 })) as typeof fetch);
  await assert.rejects(() => closed.sendTo({ kind: "dm", id: "1", userId: "1" }, "late"), /24 hours/);
});
