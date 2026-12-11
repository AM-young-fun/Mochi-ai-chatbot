import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { WeChatAdapter, parseWeChatXml, wechatDecrypt, wechatEncrypt, wechatSignature } from "../src/adapters/wechat.ts";
import { CAPABILITY_MATRIX, createChannelAdapter } from "../src/channels/factory.ts";

/**
 * WeChat Official Account callbacks are signed in the query string and, in safe mode, AES-encrypted.
 * The signature check is the security boundary: nothing unsigned may reach the brain.
 */

const APP_ID = "wx0123456789abcdef";
const TOKEN = "mochitoken";
const AES_KEY = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG"; // 43 characters
const OPENID = "oABCDEFGHIJKLMNOPQRSTUVWXYZ1";

const creds = (aes = false) => ({ appId: APP_ID, appSecret: "0123456789abcdef0123456789abcdef", token: TOKEN, ...(aes ? { encodingAESKey: AES_KEY } : {}) });

const brain = (replyText = "hello from WeChat", seen: any[] = []) =>
  ({
    handle: async (m: any) => {
      seen.push(m);
      return { text: replyText, usedSearch: false, usedVision: false };
    },
  }) as any;

function signed(extra: Record<string, string> = {}, ts = Math.floor(Date.now() / 1000)) {
  const timestamp = String(ts);
  const nonce = "12345";
  return { timestamp, nonce, signature: wechatSignature(TOKEN, timestamp, nonce), ...extra };
}

const textXml = (over: Record<string, string> = {}) => {
  const f = { ToUserName: "gh_account", FromUserName: OPENID, CreateTime: String(Math.floor(Date.now() / 1000)), MsgType: "text", Content: "你好 Mochi", MsgId: "1001", ...over };
  return `<xml>${Object.entries(f)
    .map(([k, v]) => (/^\d+$/.test(v) ? `<${k}>${v}</${k}>` : `<${k}><![CDATA[${v}]]></${k}>`))
    .join("")}</xml>`;
};

/** A fake WeChat API: hands out tokens, records every call. `failFirstSend` answers the first send with 40001. */
function fakeApi(opts: { failFirstSend?: boolean } = {}) {
  const calls: { path: string; body: any }[] = [];
  let tokens = 0;
  let failed = false;
  const http = (async (url: any, init: any) => {
    const u = new URL(String(url));
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body;
    calls.push({ path: u.pathname + (u.searchParams.get("type") ? `?type=${u.searchParams.get("type")}` : ""), body });
    const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200, headers: { "content-type": "application/json" } });
    if (u.pathname === "/cgi-bin/stable_token") return json({ access_token: `TOKEN-${++tokens}`, expires_in: 7200 });
    if (u.pathname === "/cgi-bin/message/custom/send" && opts.failFirstSend && !failed) {
      failed = true;
      return json({ errcode: 40001, errmsg: "invalid credential" });
    }
    if (u.pathname === "/cgi-bin/media/upload") return json({ type: "image", media_id: "MEDIA-1", created_at: 1 });
    return json({ errcode: 0, errmsg: "ok" });
  }) as typeof fetch;
  return { calls, http, tokenCount: () => tokens };
}

test("the capability matrix matches what the WeChat adapter declares", () => {
  const adapter = createChannelAdapter("mochi", { platform: "wechat", ...creds() }, brain());
  assert.equal(adapter.platform, "wechat");
  assert.deepEqual([...adapter.capabilities].sort(), CAPABILITY_MATRIX.wechat.slice().sort());
  assert.equal(adapter.supports("history"), false, "Official Accounts have no history API");
  assert.deepEqual(adapter.targetForRoom(OPENID, false), { kind: "dm", id: OPENID, userId: OPENID }, "every WeChat chat is one person");
});

test("the URL check echoes echostr only when the signature is right and fresh", async () => {
  const adapter = new WeChatAdapter("mochi", creds(), brain(), fakeApi().http);
  assert.equal(await adapter.verifyWebhook(signed({ echostr: "echo-123" })), "echo-123");
  await assert.rejects(() => adapter.verifyWebhook({ ...signed({ echostr: "x" }), signature: "0".repeat(40) }), /signature/);
  await assert.rejects(() => adapter.verifyWebhook({ echostr: "x" }), /signature/);
  await assert.rejects(() => adapter.verifyWebhook(signed({ echostr: "x" }, Math.floor(Date.now() / 1000) - 3600)), /too old/);
});

test("an unsigned delivery never reaches the brain", async () => {
  const seen: any[] = [];
  const adapter = new WeChatAdapter("mochi", creds(), brain("x", seen), fakeApi().http);
  await assert.rejects(() => adapter.handleWebhook(textXml(), undefined, undefined, { ...signed(), signature: "bad" }), /signature/);
  await adapter.drain();
  assert.equal(seen.length, 0);
});

test("a text message is acknowledged at once and answered through the customer service API", async () => {
  const api = fakeApi();
  const seen: any[] = [];
  const adapter = new WeChatAdapter("mochi", creds(), brain("hello from WeChat", seen), api.http);
  assert.equal(await adapter.handleWebhook(textXml(), undefined, undefined, signed()), "success");
  await adapter.drain();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].platform, "wechat");
  assert.equal(seen[0].text, "你好 Mochi");
  assert.equal(seen[0].isDirect, true);
  assert.equal(seen[0].roomId, OPENID);
  const send = api.calls.find((c) => c.path === "/cgi-bin/message/custom/send");
  assert.deepEqual(send?.body, { touser: OPENID, msgtype: "text", text: { content: "hello from WeChat" } });
  assert.ok(api.calls.some((c) => c.path === "/cgi-bin/message/custom/typing"), "shows typing while thinking");
});

test("a retried delivery is answered once", async () => {
  const api = fakeApi();
  const seen: any[] = [];
  const adapter = new WeChatAdapter("mochi", creds(), brain("once", seen), api.http);
  await adapter.handleWebhook(textXml(), undefined, undefined, signed());
  await adapter.handleWebhook(textXml(), undefined, undefined, signed());
  await adapter.drain();
  assert.equal(seen.length, 1);
});

test("safe mode: encrypted messages are checked with msg_signature and decrypted", async () => {
  const inner = textXml({ Content: "encrypted hi", MsgId: "2002" });
  const encrypted = wechatEncrypt(inner, AES_KEY, APP_ID);
  assert.equal(wechatDecrypt(encrypted, AES_KEY, APP_ID), inner, "round trip");
  assert.throws(() => wechatDecrypt(encrypted, AES_KEY, "wx_other_app_id00"), /different AppID/);

  const body = `<xml><ToUserName><![CDATA[gh_account]]></ToUserName><Encrypt><![CDATA[${encrypted}]]></Encrypt></xml>`;
  const q = signed({ encrypt_type: "aes" });
  const msgSig = wechatSignature(TOKEN, q.timestamp, q.nonce, encrypted);

  const seen: any[] = [];
  const adapter = new WeChatAdapter("mochi", creds(true), brain("ok", seen), fakeApi().http);
  await assert.rejects(() => adapter.handleWebhook(body, undefined, undefined, { ...q, msg_signature: "0".repeat(40) }), /msg_signature/);
  assert.equal(await adapter.handleWebhook(body, undefined, undefined, { ...q, msg_signature: msgSig }), "success");
  await adapter.drain();
  assert.equal(seen.length, 1);
  assert.equal(seen[0].text, "encrypted hi");

  const plainOnly = new WeChatAdapter("mochi", creds(false), brain(), fakeApi().http);
  await assert.rejects(() => plainOnly.handleWebhook(body, undefined, undefined, { ...q, msg_signature: msgSig }), /EncodingAESKey/);
});

test("a stale access token is refreshed once and the message still goes out", async () => {
  const api = fakeApi({ failFirstSend: true });
  const adapter = new WeChatAdapter("mochi", creds(), brain(), api.http);
  await adapter.sendTo({ kind: "dm", id: OPENID, userId: OPENID }, "hi");
  const sends = api.calls.filter((c) => c.path === "/cgi-bin/message/custom/send");
  assert.equal(sends.length, 2, "retried after 40001");
  assert.equal(api.tokenCount(), 2, "fetched a new token");
});

test("images are uploaded as temporary media and sent by media_id", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mochi-wechat-"));
  const file = path.join(dir, "card.jpg");
  fs.writeFileSync(file, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]));
  try {
    const api = fakeApi();
    const adapter = new WeChatAdapter("mochi", creds(), brain(), api.http);
    await adapter.replyTo(
      { botId: "mochi", platform: "wechat", roomId: OPENID, userId: OPENID, userName: "x", text: "draw", images: [], isDirect: true, mentionsBot: true },
      "your card",
      [{ file, url: "", name: "card.jpg" }],
    );
    const paths = api.calls.map((c) => c.path).filter((p) => p !== "/cgi-bin/stable_token");
    assert.deepEqual(paths, ["/cgi-bin/media/upload?type=image", "/cgi-bin/message/custom/send", "/cgi-bin/message/custom/send"], "picture first, then text");
    const sends = api.calls.filter((c) => c.path === "/cgi-bin/message/custom/send");
    assert.deepEqual(sends[0].body, { touser: OPENID, msgtype: "image", image: { media_id: "MEDIA-1" } });
    assert.equal(sends[1].body.text.content, "your card");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the XML reader takes CDATA and plain values and nothing else", () => {
  const f = parseWeChatXml("<xml><A><![CDATA[<b>not a tag</b>]]></A><B>42</B><!DOCTYPE x [<!ENTITY e SYSTEM 'file:///etc/passwd'>]><C>&e;</C></xml>");
  assert.equal(f.A, "<b>not a tag</b>");
  assert.equal(f.B, "42");
  assert.equal(f.C, "&e;", "entities are never expanded");
});
