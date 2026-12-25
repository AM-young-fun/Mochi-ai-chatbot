import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { makeStack, FakeAdapter } from "./helpers.ts";
import { ChannelManager } from "../src/channels/manager.ts";
import { createServer } from "../src/server/app.ts";
import type { PlatformAdapter } from "../src/core/types.ts";

let S: Awaited<ReturnType<typeof makeStack>>;
let base: string;
let close: () => void;
const started: string[] = [];
const platformCalls: string[] = [];
const H = { authorization: "Bearer admin-secret", "content-type": "application/json" };
const TG_OK = "123456789:AAvalid-telegram-token-xyz";

// Fake platform APIs: only TG_OK and the "good" Discord token are valid.
const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
  const u = String(url);
  platformCalls.push(`${init?.method ?? "GET"} ${u.replace(TG_OK, "<tg>")}`);
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  if (u.includes(`bot${TG_OK}/getMe`)) return ok({ ok: true, result: { username: "helpdesk_bot" } });
  if (u === "https://bots.qq.com/app/getAppAccessToken") {
    const b = JSON.parse(String(init?.body ?? "{}"));
    return b.appId === "102012345" && b.clientSecret === "good-qq-secret"
      ? ok({ access_token: "qq-token", expires_in: "7200" })
      : new Response(JSON.stringify({ code: 100016, message: "invalid appid or secret" }), { status: 200 });
  }
  if (u === "https://api.sgroup.qq.com/users/@me") return ok({ id: "999", username: "MochiQQ" });
  // Network trouble between Mochi and Telegram (what a misconfigured proxy / firewall looks like):
  if (u.includes("AAnetwork-down")) throw Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }) });
  if (u.includes("AAtimes-out")) throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  if (u.includes("AAproxy-page")) return new Response("<html><body>Access denied by proxy</body></html>", { status: 200, headers: { "content-type": "text/html" } });
  if (u.includes("AArate-limited")) return new Response(JSON.stringify({ ok: false, error_code: 429, description: "Too Many Requests: retry after 30" }), { status: 429 });
  // A real wrong token: Telegram answers 401 Unauthorized.
  if (u.includes("api.telegram.org") && u.includes("getMe")) return new Response(JSON.stringify({ ok: false, error_code: 401, description: "Unauthorized" }), { status: 401 });
  if (u.includes("api.telegram.org")) return ok({ ok: true });
  const auth = String((init?.headers as any)?.authorization ?? "");
  if (u.endsWith("/users/@me")) return auth.startsWith("Bot good-discord-token") ? ok({ id: "111", username: "Helpdesk", discriminator: "0" }) : new Response("{}", { status: 401 });
  if (u.endsWith("/applications/@me")) return init?.method === "PATCH" ? ok({}) : ok({ id: "222", flags: auth.includes("nointent") ? 0 : 1 << 19 });
  return new Response("{}", { status: 404 });
}) as typeof fetch;

before(async () => {
  S = await makeStack({ key: undefined }); // start with NO Flatkey key
  const channels = new ChannelManager(S.bots, S.secrets, S.brain, {
    http: fakeFetch,
    factory: (botId, p): PlatformAdapter => {
      const adapter = new FakeAdapter(botId, p);
      const key = `${botId}:${p}`;
      const start = adapter.start.bind(adapter);
      const stop = adapter.stop.bind(adapter);
      adapter.start = async () => {
        started.push(key);
        await start();
      };
      adapter.stop = async () => {
        started.splice(started.indexOf(key), 1);
        await stop();
      };
      return adapter;
    },
  });
  const app = createServer({
    brain: S.brain, bots: S.bots, channels, secrets: S.secrets, store: S.store, knowledge: S.knowledge, flatkey: S.flatkey,
    files: S.storage.files, adminToken: "admin-secret", publicUrl: "http://localhost", publicDir: path.join(import.meta.dirname, "..", "public"),
  });
  const server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
after(async () => {
  close();
  await S.close();
});

const j = async (p: string, init: { method?: string; body?: unknown } = {}) => {
  const r = await fetch(base + p, { method: init.method, headers: H, body: init.body ? JSON.stringify(init.body) : undefined });
  return { status: r.status, body: (await r.json()) as any };
};
const widget = (bot: string, text: string) =>
  fetch(`${base}/api/widget/${bot}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: "s1", text }) }).then((r) => r.json() as any);

test("admin API requires the token", async () => {
  assert.equal((await fetch(base + "/api/admin/overview")).status, 401);
});

test("starts unbound with the tracked create-key link, and bots ask for a key", async () => {
  const { body } = await j("/api/admin/overview");
  assert.equal(body.flatkey.bound, false);
  const u = new URL(body.flatkey.keysUrl);
  assert.equal(u.searchParams.get("utm_source"), "mochi_bot");
  assert.equal(u.searchParams.get("utm_medium"), "local_deploy");
  const n = S.mock.calls.length;
  assert.match((await widget("mochi", "hi")).reply, /bind a Flatkey API key/);
  assert.equal(S.mock.calls.length, n);
});

test("binds a Flatkey key: rejects bad ones, saves good ones 0600 and masked", async () => {
  const bad = await j("/api/admin/flatkey", { method: "PUT", body: { apiKey: "bad-key-1234567890" } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /rejected/);
  const key = "fk-live-abcdef1234567890";
  const ok = await j("/api/admin/flatkey", { method: "PUT", body: { apiKey: key } });
  assert.equal(ok.body.bound, true);
  assert.ok(!JSON.stringify(ok.body).includes(key));
  const file = path.join(S.dir, "secrets.json");
  // POSIX modes don't exist on Windows (NTFS reports 0666 whatever we chmod), so the
  // 0600 guarantee is only assertable where the platform implements it.
  await S.secrets.flush();
  if (S.storage.db.dialect === "sqlite" && process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(JSON.parse((await S.storage.docs.get("secrets"))!).flatkeyApiKey, key);
  assert.match((await widget("mochi", "hello there")).reply, /you said/);
});

test("model list comes from the Flatkey catalog, grouped by provider", async () => {
  const { body } = await j("/api/admin/models");
  const ids = body.models.map((m: any) => m.id);
  assert.ok(ids.includes("deepseek-v4-1-flash"));
  assert.equal(body.models.find((m: any) => m.id === "deepseek-v4-1-flash").provider, "DeepSeek");
  assert.equal(body.models.find((m: any) => m.id === "claude-haiku-5-5").provider, "Anthropic");
  // Defaults for new bots are in the catalog.
  const b = S.bots.get("mochi")!;
  for (const m of Object.values(b.models)) assert.ok(ids.includes(m), `${m} should be a Flatkey model`);
});

test("create a Q&A bot, edit its persona, preview the prompt", async () => {
  const { body } = await j("/api/admin/bots", { method: "POST", body: { preset: "qa", name: "Helpdesk" } });
  const id = body.bot.id;
  assert.equal(body.bot.mode, "qa");
  const up = await j(`/api/admin/bots/${id}`, { method: "PUT", body: { persona: { description: "Answers questions about Acme.", avatar: "🛟", tone: "calm" } } });
  assert.equal(up.body.bot.persona.description, "Answers questions about Acme.");
  assert.match(up.body.personaPrompt, /You are Helpdesk\. Answers questions about Acme\./);
  const prev = await j(`/api/admin/bots/${id}/persona-preview`, { method: "POST", body: { persona: { name: "Draft name" } } });
  assert.match(prev.body.prompt, /^You are Draft name\./);
  assert.equal(S.bots.get(id)!.persona.name, "Helpdesk", "preview doesn't save");
  const cfg = await fetch(`${base}/api/widget/${id}/config`).then((r) => r.json() as any);
  assert.deepEqual([cfg.name, cfg.avatar, cfg.description], ["Helpdesk", "🛟", "Answers questions about Acme."]);
  assert.equal(cfg.character?.model, "/widget/characters/mochi.livliv", "every bot gets the Mochi LivLiv character by default");
  const classic = await j(`/api/admin/bots/${id}`, { method: "PUT", body: { persona: { character: "none" } } });
  assert.equal(classic.body.bot.persona.character, "none");
  assert.equal(((await (await fetch(`${base}/api/widget/${id}/config`)).json()) as any).character, null, "classic chat box");
  const legacy = await j(`/api/admin/bots/${id}`, { method: "PUT", body: { persona: { character: "auto" } } });
  assert.equal(legacy.body.bot.persona.character, "mochi", "old \"auto\" setting means Mochi now");
  const custom = await j(`/api/admin/bots/${id}`, { method: "PUT", body: { persona: { character: "custom", characterPeek: "https://cdn.example/peek.webp", characterModel: "javascript:alert(1)" } } });
  assert.equal(custom.body.bot.persona.characterModel, "", "only https:// or server paths are kept");
  const cfg2 = await fetch(`${base}/api/widget/${id}/config`).then((r) => r.json() as any);
  assert.deepEqual(cfg2.character, { peek: "https://cdn.example/peek.webp", model: "" });
  const first = await fetch(`${base}/api/widget/${S.bots.list()[0].id}/config`).then((r) => r.json() as any);
  assert.equal(first.character?.peek, "/widget/characters/mochi-peek.webp", "companion bots get Mochi");
  const ov = await j("/api/admin/overview");
  assert.equal(ov.body.bots.length, 2);
});

test("knowledge base: add text, file and test retrieval; the bot answers from it", async () => {
  const id = S.bots.list()[1].id;
  const t = await j(`/api/admin/bots/${id}/knowledge/text`, { method: "POST", body: { title: "Shipping", text: "We ship worldwide. Orders ship within 2 business days." } });
  assert.equal(t.body.doc.title, "Shipping");
  const md = Buffer.from("# Warranty\n\nAll Acme products carry a 2-year warranty covering manufacturing defects.").toString("base64");
  const f = await j(`/api/admin/bots/${id}/knowledge/file`, { method: "POST", body: { filename: "warranty.md", data: md } });
  assert.equal(f.body.doc.source, "file");
  const badType = await j(`/api/admin/bots/${id}/knowledge/file`, { method: "POST", body: { filename: "x.exe", data: md } });
  assert.match(badType.body.error, /Unsupported file type/);
  const local = await j(`/api/admin/bots/${id}/knowledge/url`, { method: "POST", body: { url: "http://127.0.0.1:1/secret" } });
  assert.match(local.body.error, /Private, loopback or reserved/);

  const test = await j(`/api/admin/bots/${id}/knowledge/test`, { method: "POST", body: { question: "how long is the warranty?" } });
  assert.equal(test.body.hits[0].title, "warranty");
  assert.match((await widget(id, "How long is the warranty?")).reply, /2-year warranty/);

  const docs = (await j(`/api/admin/bots/${id}/knowledge`)).body.docs;
  assert.equal(docs.length, 2);
  await j(`/api/admin/bots/${id}/knowledge/${docs[0].id}`, { method: "DELETE" });
  assert.equal((await j(`/api/admin/bots/${id}/knowledge`)).body.docs.length, 1);
});

test("channels: verify tokens before saving, start the bot, sync description", async () => {
  const id = S.bots.list()[1].id;
  const bad = await j(`/api/admin/bots/${id}/channels/telegram`, { method: "PUT", body: { token: "123456789:AAwrong-telegram-token-xyz" } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /Telegram rejected this token/);
  // Couldn't reach Telegram ≠ wrong token.
  for (const [token, detail] of [
    ["123456789:AAnetwork-down-token-xyzabc", /ECONNRESET/],
    ["123456789:AAtimes-out-token-xyzabcdef", /timed out/],
    ["123456789:AAproxy-page-token-xyzabcde", /not the platform's API/],
  ] as const) {
    const r = await j(`/api/admin/bots/${id}/channels/telegram`, { method: "PUT", body: { token } });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /^Couldn't reach Telegram \(api\.telegram\.org\)/, token);
    assert.match(r.body.error, detail, token);
    assert.match(r.body.error, /not a wrong token/);
    assert.match(r.body.error, /HTTPS_PROXY/);
    assert.doesNotMatch(r.body.error, /rejected/);
    assert.ok(!r.body.error.includes(token), "token never echoed back");
  }
  const limited = await j(`/api/admin/bots/${id}/channels/telegram`, { method: "PUT", body: { token: "123456789:AArate-limited-token-xyzab" } });
  assert.match(limited.body.error, /rate-limiting/);
  const shape = await j(`/api/admin/bots/${id}/channels/telegram`, { method: "PUT", body: { token: "nope" } });
  assert.match(shape.body.error, /looks like 123456789/);

  const ok = await j(`/api/admin/bots/${id}/channels/telegram`, { method: "PUT", body: { token: TG_OK } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.channel.identity.account, "@helpdesk_bot");
  assert.equal(ok.body.channel.identity.link, "https://t.me/helpdesk_bot");
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(started.includes(`${id}:telegram`), "adapter started");
  assert.ok(platformCalls.some((c) => c.includes("setMyDescription")), "description synced to Telegram");
  assert.ok(!JSON.stringify(ok.body).includes(TG_OK), "token never returned");

  // Same token can't serve two bots.
  const dup = await j(`/api/admin/bots/mochi/channels/telegram`, { method: "PUT", body: { token: TG_OK } });
  assert.match(dup.body.error, /already connected to "Helpdesk"/);

  // Discord: needs the Message Content intent.
  const noIntent = await j(`/api/admin/bots/mochi/channels/discord`, { method: "PUT", body: { token: "good-discord-token-nointent-aaaaaa" } });
  assert.match(noIntent.body.error, /Message Content Intent/);
  const badDiscord = await j(`/api/admin/bots/mochi/channels/discord`, { method: "PUT", body: { token: "wrong-discord-token-aaaaaaaaaaaaaaa" } });
  assert.match(badDiscord.body.error, /Discord rejected this token/);
  const d = await j(`/api/admin/bots/mochi/channels/discord`, { method: "PUT", body: { token: "good-discord-token-aaaaaaaaaaaaaaaa" } });
  assert.equal(d.status, 200);
  // bot + applications.commands: Discord only adds a bot user when the invite asks for "bot".
  assert.match(d.body.channel.identity.link, /client_id=222&scope=bot%20applications\.commands&permissions=68608/);

  // QQ: AppID + AppSecret verified through the official token endpoint.
  const qqShape = await j(`/api/admin/bots/mochi/channels/qq`, { method: "PUT", body: { appId: "abc", appSecret: "x" } });
  assert.match(qqShape.body.error, /AppID is a number/);
  const qqBad = await j(`/api/admin/bots/mochi/channels/qq`, { method: "PUT", body: { appId: "102012345", appSecret: "wrong-qq-secret" } });
  assert.match(qqBad.body.error, /QQ rejected this AppID/);
  const qq = await j(`/api/admin/bots/mochi/channels/qq`, { method: "PUT", body: { appId: "102012345", appSecret: "good-qq-secret" } });
  assert.equal(qq.status, 200);
  assert.match(qq.body.channel.identity.account, /^MochiQQ/);
  assert.ok(!JSON.stringify(qq.body).includes("good-qq-secret"), "secret never returned");
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(started.includes("mochi:qq"));
  const ov = await j("/api/admin/overview");
  assert.ok(ov.body.bots.find((b: any) => b.id === "mochi").channels.some((c: any) => c.platform === "qq" && c.running));

  // Changing the description re-syncs it.
  platformCalls.length = 0;
  await j(`/api/admin/bots/${id}`, { method: "PUT", body: { persona: { description: "New description" } } });
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(platformCalls.some((c) => c.includes("setMyDescription")));

  // Pause → stops; resume → starts; disconnect → stops and forgets the token.
  await j(`/api/admin/bots/${id}`, { method: "PUT", body: { channels: { telegram: { enabled: false } } } });
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(!started.includes(`${id}:telegram`));
  await j(`/api/admin/bots/${id}`, { method: "PUT", body: { channels: { telegram: { enabled: true } } } });
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(started.includes(`${id}:telegram`));
  const un = await j(`/api/admin/bots/${id}/channels/telegram`, { method: "DELETE" });
  assert.equal(un.body.channel.bound, false);
  assert.ok(!started.includes(`${id}:telegram`));
  assert.equal(S.secrets.channels(id).telegram, undefined);
});

test("deleting a bot stops its channels and erases its data", async () => {
  const id = S.bots.list()[1].id;
  await j(`/api/admin/bots/${id}/channels/telegram`, { method: "PUT", body: { token: TG_OK } });
  await new Promise((r) => setTimeout(r, 50));
  const del = await j(`/api/admin/bots/${id}`, { method: "DELETE" });
  assert.equal(del.body.ok, true);
  assert.ok(!started.includes(`${id}:telegram`));
  assert.equal((await S.knowledge.count(id)), 0);
  assert.equal(S.secrets.channels(id).telegram, undefined);
  assert.equal((await j(`/api/admin/bots/${id}`)).status, 404);
  const last = await j(`/api/admin/bots/mochi`, { method: "DELETE" });
  assert.match(last.body.error, /at least one bot/);
});

test("usage can be filtered per bot", async () => {
  const all = await j("/api/admin/usage?days=1");
  const mochi = await j("/api/admin/usage?days=1&bot=mochi");
  assert.ok(all.body.rows.length >= 1);
  assert.ok(mochi.body.rows.every((r: any) => r.botId === "mochi"));
});

test("TRUST_PROXY: default trusts only loopback; numbers, booleans and lists pass through", async () => {
  const { trustProxySetting } = await import("../src/server/app.ts");
  assert.equal(trustProxySetting(undefined), "loopback");
  assert.equal(trustProxySetting(""), "loopback");
  assert.equal(trustProxySetting("1"), 1);
  assert.equal(trustProxySetting("true"), true);
  assert.equal(trustProxySetting("off"), false);
  assert.equal(trustProxySetting("loopback, 10.0.0.0/8"), "loopback, 10.0.0.0/8");
});

test("backup: download a bot's memory, knowledge and settings, then import it into another bot", async () => {
  await S.store.touchPerson("mochi", "discord", "bk-u", "Bea", 1000);
  await S.store.updatePersonProfile("mochi", "discord", "bk-u", { facts: ["collects stamps"] });
  await S.store.addMessage({ botId: "mochi", platform: "discord", roomId: "bk-room", userId: "bk-u", userName: "Bea", text: "stamp swap on friday?", hasImage: false, isBot: false, ts: 1000 });
  await S.store.bumpRoom("mochi", "discord", "bk-room", "#stamps");
  await S.knowledge.addDocument("mochi", "Stamp club rules", "text", "", "Meetings are every Friday at 6pm. Bring your duplicates to swap.");

  const res = await fetch(`${base}/api/admin/bots/mochi/backup`, { headers: { authorization: "Bearer admin-secret" } });
  assert.match(res.headers.get("content-disposition") ?? "", /attachment; filename="mochi-.+\.json"/);
  const backup = await res.json();
  assert.equal(backup.format, "mochi-backup");
  assert.ok(!JSON.stringify(backup).includes("fk-live-"), "no keys in the file");
  assert.ok(backup.memory.people.some((p: any) => p.user_id === "bk-u"));
  assert.ok(backup.knowledge.some((d: any) => d.title === "Stamp club rules"));

  const target = (await j("/api/admin/bots", { method: "POST", body: { preset: "blank", name: "Restored" } })).body.bot;
  const bad = await j(`/api/admin/bots/${target.id}/restore`, { method: "POST", body: { backup: { hello: 1 } } });
  assert.equal(bad.status, 400);
  const r = await j(`/api/admin/bots/${target.id}/restore`, { method: "POST", body: { backup, settings: true } });
  assert.equal(r.status, 200);
  assert.ok(r.body.people >= 1 && r.body.docs >= 1);
  assert.deepEqual((await S.store.getPerson(target.id, "discord", "bk-u"))?.facts, ["collects stamps"]);
  assert.equal((await S.store.recentMessages(target.id, "discord", "bk-room", 5)).at(-1)?.text, "stamp swap on friday?");
  assert.equal((await S.knowledge.search(target.id, "when are meetings"))[0]?.title, "Stamp club rules");
  assert.equal(S.bots.get(target.id)!.persona.name, S.bots.get("mochi")!.persona.name, "settings came along");
  assert.equal(S.bots.get(target.id)!.id, target.id, "but not the id");
  await j(`/api/admin/bots/${target.id}`, { method: "DELETE" });
});

test("custom website character: upload a .livliv (its cover becomes the peek) and a peek picture; the widget serves both", async () => {
  const up = (kind: string, body: Buffer) =>
    fetch(`${base}/api/admin/bots/mochi/character/${kind}`, { method: "POST", headers: { authorization: "Bearer admin-secret", "content-type": "application/octet-stream" }, body: new Uint8Array(body) });
  const livliv = fs.readFileSync(path.join(import.meta.dirname, "..", "public", "widget", "characters", "mochi.livliv"));

  const r = await up("model", livliv);
  assert.equal(r.status, 200);
  const m = (await r.json()) as any;
  assert.match(m.model, /^\/widget\/files\/[0-9a-f]{32}\.livliv$/);
  assert.match(m.peek, /^\/widget\/files\/[0-9a-f]{32}\.webp$/);
  assert.equal(m.name, "mochi");
  // Same bytes again: same file.
  assert.equal(((await (await up("model", livliv)).json()) as any).model, m.model);

  const got = await fetch(base + m.model);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("access-control-allow-origin"), "*");
  assert.match(got.headers.get("cache-control") ?? "", /immutable/);
  assert.ok(Buffer.from(await got.arrayBuffer()).equals(livliv));
  assert.equal((await fetch(base + m.peek)).headers.get("content-type"), "image/webp");

  const peekFile = fs.readFileSync(path.join(import.meta.dirname, "..", "public", "widget", "characters", "mochi-peek.webp"));
  const pk = (await (await up("peek", peekFile)).json()) as any;
  assert.match(pk.peek, /\.webp$/);

  // Wrong files are turned away with a reason.
  const bad = await up("model", Buffer.from("definitely not a zip file at all"));
  assert.equal(bad.status, 400);
  assert.match(((await bad.json()) as any).error, /isn't a \.livliv file/);
  assert.equal((await up("peek", Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).status, 400);
  assert.equal((await fetch(base + "/widget/files/0123456789abcdef0123456789abcdef.webp")).status, 404);
  assert.equal((await fetch(base + "/widget/files/..%2F..%2Fetc%2Fpasswd")).status, 404);

  // Saved in the persona, the widget config hands both to the widget.
  await j("/api/admin/bots/mochi", { method: "PUT", body: { persona: { character: "custom", characterModel: m.model, characterPeek: pk.peek } } });
  const cfg = (await (await fetch(`${base}/api/widget/mochi/config`)).json()) as any;
  assert.deepEqual(cfg.character, { peek: pk.peek, model: m.model });
  await j("/api/admin/bots/mochi", { method: "PUT", body: { persona: { character: "auto", characterModel: "", characterPeek: "" } } });
});

test("website visitors: a name they give is used right away and remembered for their id", async () => {
  const say = (text: string, extra: object = {}) =>
    fetch(`${base}/api/widget/mochi/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: "w-name1", text, ...extra }) }).then((r) => r.json() as any);
  assert.equal((await say("hello", { name: "Site User" })).visitor, "Site User");
  assert.equal((await say("btw my name is alex")).visitor, "Alex");
  assert.equal((await S.store.getPerson("mochi", "web", "w-name1"))!.displayName, "Alex");
  // Later messages (and the site's name) don't undo it.
  assert.equal((await say("what's up?", { name: "Site User" })).visitor, "Alex");
  assert.match(S.mock.calls.at(-1)!.body.messages[0].content, /replying to Alex/);
  // A new visitor with no name is just "visitor".
  const other = await fetch(`${base}/api/widget/mochi/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: "w-name2", text: "hi" }) }).then((r) => r.json() as any);
  assert.equal(other.visitor, "visitor");
});

test("LINE webhook: answers 200 before LINE is connected (so the console's Verify passes), 404 for unknown bots", async () => {
  const post = (id: string) => fetch(`${base}/webhook/line/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"destination":"x","events":[]}' });
  const r = await post("mochi");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, connected: false });
  assert.equal((await post("no-such-bot")).status, 404);
});

test("WhatsApp webhook: verify needs WhatsApp connected; deliveries answer 200 before that, 404 for unknown bots", async () => {
  const verify = (id: string) => fetch(`${base}/webhook/whatsapp/${id}?hub.mode=subscribe&hub.verify_token=mochi-verify&hub.challenge=42`);
  assert.equal((await verify("mochi")).status, 503);
  assert.equal((await verify("no-such-bot")).status, 404);
  const post = (id: string) => fetch(`${base}/webhook/whatsapp/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"object":"whatsapp_business_account","entry":[]}' });
  const r = await post("mochi");
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, connected: false });
  assert.equal((await post("no-such-bot")).status, 404);
});

test("QQ webhook: 503 when the bot exists but QQ isn't connected, 404 for unknown bots", async () => {
  const post = (id: string) => fetch(`${base}/webhook/qq/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"op":13,"d":{"plain_token":"x","event_ts":"1"}}' });
  assert.equal((await post("mochi")).status, 503);
  assert.equal((await post("no-such-bot")).status, 404);
});

test("custom channel callback: 503 when the bot exists but the channel isn't connected, 404 for unknown bots", async () => {
  const post = (id: string) => fetch(`${base}/webhook/custom/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: '{"type":"ping"}' });
  assert.equal((await post("mochi")).status, 503);
  assert.equal((await post("no-such-bot")).status, 404);
});

test("custom channel: saved name and URIs come back to the form, the secret doesn't, and an empty secret keeps the saved one", async () => {
  const secret = "0123456789abcdef-shared";
  const uris = { sendMessageUri: "https://bridge.example.com/message", sendAudioUri: "https://bridge.example.com/audio" };
  const put = (body: unknown) => j("/api/admin/bots/mochi/channels/custom", { method: "PUT", body });
  const opened = async () => {
    const { body } = await j("/api/admin/bots/mochi");
    assert.ok(!JSON.stringify(body).includes(secret), "the shared secret must never reach the browser");
    return body.channels.find((c: any) => c.platform === "custom").settings;
  };
  try {
    assert.equal(await opened(), undefined);
    assert.equal((await put({ ...uris, secret: "" })).status, 400, "a first connect still needs a secret");

    assert.equal((await put({ name: "My bridge", ...uris, secret })).status, 200);
    assert.deepEqual(await opened(), { name: "My bridge", ...uris });

    // Change one field, clear another, leave the secret empty.
    assert.equal((await put({ name: "Renamed", sendMessageUri: uris.sendMessageUri, sendAudioUri: "", secret: "" })).status, 200);
    assert.deepEqual(await opened(), { name: "Renamed", sendMessageUri: uris.sendMessageUri });
    assert.equal(S.secrets.channels("mochi").custom?.secret, secret);

    assert.equal((await put({ ...uris, secret: "a-brand-new-secret-value" })).status, 200);
    assert.equal(S.secrets.channels("mochi").custom?.secret, "a-brand-new-secret-value");
  } finally {
    await j("/api/admin/bots/mochi/channels/custom", { method: "DELETE" });
  }
  assert.equal(await opened(), undefined);
});

test("voice: widget reply carries an mp3 data URL; dashboard preview returns audio or a clear error", async () => {
  const auth = H;
  const noModel = await fetch(`${base}/api/admin/bots/mochi/voice-preview`, { method: "POST", headers: auth, body: JSON.stringify({ voice: { model: "" } }) });
  assert.equal(noModel.status, 400);
  const ok = await fetch(`${base}/api/admin/bots/mochi/voice-preview`, { method: "POST", headers: auth, body: JSON.stringify({ voice: { model: "tts-1", voice: "alloy" } }) });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "audio/mpeg");
  const bad = await fetch(`${base}/api/admin/bots/mochi/voice-preview`, { method: "POST", headers: auth, body: JSON.stringify({ voice: { model: "bad-model" } }) });
  assert.equal(bad.status, 502);
  assert.match((await bad.json()).error, /model not found/);

  await fetch(`${base}/api/admin/bots/mochi`, { method: "PUT", headers: auth, body: JSON.stringify({ voice: { mode: "always", model: "tts-1" } }) });
  try {
    const r = await fetch(`${base}/api/widget/mochi/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: "voice-visitor-1", text: "hello" }) });
    const j = await r.json();
    assert.ok(j.reply);
    assert.match(j.audio, /^data:audio\/mpeg;base64,/);
  } finally {
    await fetch(`${base}/api/admin/bots/mochi`, { method: "PUT", headers: auth, body: JSON.stringify({ voice: { mode: "off", model: "" } }) });
  }
});

test("schedule targets: readable names, private chats named after the person, no website rooms", async () => {
  await S.store.touchPerson("mochi", "qq", "OPENID9", "Boyuan", Date.now());
  await S.store.addMessage({ botId: "mochi", platform: "qq", roomId: "c2c:OPENID9", userId: "OPENID9", userName: "Boyuan", text: "hi", hasImage: false, isBot: false, ts: Date.now() });
  await S.store.bumpRoom("mochi", "qq", "c2c:OPENID9", "");
  for (const [u, n] of [["A1", "Sam"], ["A2", "Lee"]]) {
    await S.store.addMessage({ botId: "mochi", platform: "qq", roomId: "group:GROUPABCD", userId: u, userName: n, text: "yo", hasImage: false, isBot: false, ts: Date.now() });
  }
  await S.store.bumpRoom("mochi", "qq", "group:GROUPABCD", "QQ group");
  await S.store.addMessage({ botId: "mochi", platform: "web", roomId: "visitor-x", userId: "visitor-x", userName: "v", text: "hi", hasImage: false, isBot: false, ts: Date.now() });
  await S.store.bumpRoom("mochi", "web", "visitor-x", "");
  const { targets } = await (await fetch(`${base}/api/admin/bots/mochi/schedule-targets`, { headers: H })).json();
  const dm = targets.find((x: any) => x.roomId === "c2c:OPENID9");
  assert.equal(dm.isDirect, true);
  assert.deepEqual(dm.names, ["Boyuan"]);
  const g = targets.find((x: any) => x.roomId === "group:GROUPABCD");
  assert.equal(g.isDirect, false);
  assert.equal(g.title, "", "generic 'QQ group' isn't a name");
  assert.deepEqual(new Set(g.names), new Set(["Sam", "Lee"]));
  assert.equal(g.idTail, "ABCD");
  assert.ok(!targets.some((x: any) => x.platform === "web"));
});
