/**
 * Mock tools for the custom channel (docs/custom-channel.md).
 *
 *   npx tsx scripts/custom-channel-mock.ts bridge --secret <secret> [--port 8787]
 *       A fake bridge. Point the custom channel's URIs at it:
 *         login   http://localhost:8787/login        message http://localhost:8787/message
 *         image   http://localhost:8787/image        audio   http://localhost:8787/audio
 *         video   http://localhost:8787/video
 *       It checks Mochi's signature, prints every request, and saves pictures, audio and video to
 *       ./mock-bridge-out/ so you can open exactly what Mochi sent.
 *
 *   npx tsx scripts/custom-channel-mock.ts send <fixture.json> --to <callback URI> --secret <secret> [--sync]
 *       Signs a fixture (e.g. docs/examples/custom-channel/inbound-image-base64.json) and posts it to Mochi
 *       as the bridge would. The message id gets a fresh suffix so it is never dropped as a repeat.
 *
 *   npx tsx scripts/custom-channel-mock.ts fixtures
 *       Rewrites docs/examples/custom-channel/outbound-*.json from the real adapter, so they always show
 *       exactly what Mochi sends.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { CustomAdapter, signCustom } from "../src/adapters/custom.ts";

const EXAMPLES = path.resolve(import.meta.dirname, "..", "docs", "examples", "custom-channel");
const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

function signedHeaders(secret: string, body: string) {
  const ts = String(Date.now());
  return { "content-type": "application/json", "x-mochi-timestamp": ts, "x-mochi-signature": signCustom(secret, ts, body) };
}

function verified(secret: string, req: http.IncomingMessage, body: string): boolean {
  const ts = String(req.headers["x-mochi-timestamp"] ?? "");
  const got = Buffer.from(String(req.headers["x-mochi-signature"] ?? ""));
  const want = Buffer.from(signCustom(secret, ts, body));
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "audio/mpeg": "mp3", "audio/ogg": "ogg", "video/mp4": "mp4" };

function bridge() {
  const secret = flag("secret");
  if (!secret) throw new Error("--secret is required (the same shared secret as in the dashboard)");
  const port = Number(flag("port") ?? 8787);
  const out = path.resolve("mock-bridge-out");
  fs.mkdirSync(out, { recursive: true });
  http
    .createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const ok = verified(secret, req, body);
        const send = (status: number, json: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
        if (!ok) {
          console.log(`✗ ${req.url}: bad signature`);
          return send(401, { ok: false, error: "bad signature" });
        }
        const p = JSON.parse(body || "{}");
        const where = p.chat ? `${p.chat.kind} ${p.chat.id}` : "";
        if (p.type === "login") {
          console.log(`✓ login (callbackUrl: ${p.callbackUrl ?? "not sent"})`);
          return send(200, { ok: true, token: "mock-token", expiresIn: 3600, account: { id: "mock", name: "Mock bridge" } });
        }
        console.log(`✓ ${p.type} → ${where}${p.replyTo ? ` (reply to ${p.replyTo})` : ""}${req.headers.authorization ? ` [${req.headers.authorization}]` : ""}`);
        if (p.type === "message") console.log(`    ${String(p.text).replace(/\n/g, "\n    ")}`);
        const file = p.image ?? p.audio ?? p.video;
        if (file?.data) {
          const name = `${Date.now()}-${p.type}.${EXT[file.mimeType] ?? "bin"}`;
          fs.writeFileSync(path.join(out, name), Buffer.from(file.data, "base64"));
          console.log(`    ${file.mimeType}, ${Math.round((file.data.length * 3) / 4 / 1024)} KB → mock-bridge-out/${name}${file.voice ? " (voice reply)" : ""}${file.url ? `\n    url: ${file.url}` : ""}`);
        }
        send(200, { ok: true, messageId: `mock-${Date.now()}` });
      });
    })
    .listen(port, () => console.log(`mock bridge on http://localhost:${port} (login, message, image, audio, video), saving files to ${out}`));
}

async function send() {
  const file = args[1];
  const to = flag("to");
  const secret = flag("secret");
  if (!file || !to || !secret) throw new Error("usage: send <fixture.json> --to <callback URI> --secret <secret> [--sync]");
  const payload = JSON.parse(fs.readFileSync(file, "utf8"));
  payload.id = `${payload.id}-${Date.now().toString(36)}`;
  if (args.includes("--sync")) payload.replyMode = "sync";
  const body = JSON.stringify(payload);
  const res = await fetch(to, { method: "POST", headers: signedHeaders(secret, body), body });
  const text = await res.text();
  console.log(`HTTP ${res.status}`);
  console.log(text.length > 2000 ? `${text.slice(0, 2000)}…` : text);
}

/** Runs the real adapter against a recorder, so the outbound fixtures are exactly what Mochi posts. */
async function fixtures() {
  const recorded: Record<string, unknown> = {};
  const recorder = (async (url: any, init: any) => {
    const body = JSON.parse(init.body);
    recorded[body.type] ??= body;
    return Response.json({ ok: true });
  }) as typeof fetch;
  const adapter = new CustomAdapter(
    "mochi",
    { sendMessageUri: "https://bridge.example.com/mochi/message", sendImageUri: "https://bridge.example.com/mochi/image", secret: "x".repeat(16) },
    { publicUrl: "" } as any,
    recorder,
  );
  const msg = { botId: "mochi", platform: "custom" as const, roomId: "group-42", userId: "u-ana", userName: "Ana", text: "", images: [], isDirect: false, mentionsBot: true, ref: "msg-1002" };
  await adapter.replyTo(msg, "It's a soft pink square 🌸", [{ file: path.join(EXAMPLES, "sample.png"), url: "https://mochi.example.com/files/sample.png", name: "sample.png" }]);
  for (const [type, body] of Object.entries(recorded)) {
    const name = `outbound-${type}.json`;
    fs.writeFileSync(path.join(EXAMPLES, name), `${JSON.stringify(body, null, 2)}\n`);
    console.log(`wrote ${name}`);
  }
}

const mode = args[0];
const run = mode === "bridge" ? bridge : mode === "send" ? send : mode === "fixtures" ? fixtures : null;
if (!run) {
  console.log("usage: custom-channel-mock.ts bridge|send|fixtures (see the comment at the top of the file)");
  process.exit(1);
}
Promise.resolve(run()).catch((err) => {
  console.error((err as Error).message);
  process.exit(1);
});
