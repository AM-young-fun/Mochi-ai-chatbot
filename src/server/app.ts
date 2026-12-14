import { describeWhen, parseLocal, tzOf, type Scheduler, type ScheduledTask } from "../core/scheduler.ts";
import { speakableText } from "../core/voice.ts";
import express, { type NextFunction, type Request, type Response } from "express";
import { AdminAuth, AuthError, isLocalRequest } from "../core/admin-auth.ts";
import crypto from "node:crypto";
import path from "node:path";
import type { Brain } from "../core/brain.ts";
import type { BotRegistry, BotSettings } from "../core/bots.ts";
import { chatTimezone, deepMerge, sanitize, widgetCharacter } from "../core/bots.ts";
import { PRESETS, buildPersonaPrompt, type PresetId } from "../core/persona.ts";
import { maskKey, type ChannelPlatform, type SecretsStore } from "../core/secrets.ts";
import type { Platform } from "../core/types.ts";
import type { ChannelManager } from "../channels/manager.ts";
import { CHANNEL_PLATFORMS } from "../channels/manager.ts";
import type { FlatkeyClient, FlatkeyModel } from "../flatkey/client.ts";
import type { MemoryStore } from "../memory/store.ts";
import type { KnowledgeDoc, KnowledgeStore } from "../knowledge/store.ts";
import type { StorageReport } from "../db/advice.ts";
import { statedName } from "../core/names.ts";
import { inspectLivliv, MAX_MODEL_BYTES, MAX_PICTURE_BYTES, pictureType, type FileStore } from "../db/files.ts";
import { extractFileText, fetchUrlText, SUPPORTED_FILE_TYPES } from "../knowledge/ingest.ts";
import { detectDocLang, missingLanguages, translateDocument } from "../knowledge/translate.ts";
import { WHY_FLATKEY, flatkeyUrl } from "../flatkey/why.ts";
import { mountMcp } from "./mcp.ts";

export interface ServerDeps {
  brain: Brain;
  bots: BotRegistry;
  channels: ChannelManager;
  secrets: SecretsStore;
  envFlatkeyKey?: string;
  store: MemoryStore;
  knowledge: KnowledgeStore;
  flatkey: FlatkeyClient;
  /** Scheduled messages (absent in some tests). */
  scheduler?: Scheduler;
  /** Legacy: a plain-text admin token (tests, scripts). Ignored when adminAuth is given. */
  adminToken?: string;
  /** Dashboard password (hashed ADMIN_TOKEN, first-run setup). */
  adminAuth?: AdminAuth;
  publicUrl: string;
  publicDir: string;
  /** GA4 measurement id (G-XXXXXXX). Served through /ga.js; empty disables analytics. */
  gaId?: string;
  /** Database, RAM layer and memory, with advice (dashboard Storage page). */
  storageReport?: () => Promise<StorageReport>;
  /** Uploaded widget files (custom characters, peek pictures). */
  files?: FileStore;
}

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

/**
 * GA4 cross-domain measurement (the `_gl` linker), mirroring `ANALYTICS_LINKER_DOMAINS` in
 * website/lib/links.ts. The dashboard runs on console.flatkey.ai: a visit that arrived from the
 * site — or from a Google ad — keeps its `_gl` on the way in, and links back out get decorated, so
 * GA4 books one session with the original source instead of a second direct one. Both sites must
 * run the same measurement id for this to mean anything; `test/analytics.test.ts` keeps this list
 * and the website's identical.
 */
const GA_LINKER_DOMAINS = ["www.mochichatbot.com", "mochichatbot.com", "flatkey.ai", "console.flatkey.ai"];

/**
 * "fetch failed" alone sends people looking at the wrong platform. When the failure is
 * network/DNS/TLS rather than an API answer, say so and name the host that failed.
 */
function networkHint(err: unknown): string {
  const e = err as Error & { cause?: { code?: string } };
  const msg = e?.message ?? String(err);
  if (/Couldn't reach QQ|Couldn't verify|Flatkey rejected/.test(msg)) return msg;
  const code = e?.cause?.code;
  const networkish =
    err instanceof TypeError ||
    /fetch failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|socket hang up|certificate|TLS|aborted|timeout/i.test(msg);
  if (!networkish) return msg;
  return (
    `${msg}${code ? ` (${code})` : ""} — this server can't reach flatkey.ai. ` +
    `Check outbound network / TLS / proxy: Mochi needs router.flatkey.ai and console.flatkey.ai.`
  );
}

/**
 * Express "trust proxy" from TRUST_PROXY. Default "loopback": only a reverse proxy on the same
 * machine is trusted. Behind a cloud ingress (Sealos, Railway, Render…) set TRUST_PROXY=1 so
 * per-visitor rate limits see the real client IP instead of the ingress's.
 * Accepts a hop count ("1"), "true"/"false", or Express's names/CIDRs ("loopback, 10.0.0.0/8").
 */
export function trustProxySetting(raw: string | undefined): boolean | number | string {
  const v = (raw ?? "").trim();
  if (!v) return "loopback";
  if (/^\d+$/.test(v)) return Number(v);
  if (/^(true|yes|on)$/i.test(v)) return true;
  if (/^(false|no|off)$/i.test(v)) return false;
  return v;
}

export function createServer(d: ServerDeps) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", trustProxySetting(process.env.TRUST_PROXY));
  // LINE (and any future webhook channel) needs the raw body to check X-Line-Signature, so
  // it has to be mounted before the JSON parser rewrites the payload.
  app.post("/webhook/line/:botId", express.raw({ type: "*/*", limit: "1mb" }), async (req, res) => {
    const botId = String(req.params.botId);
    const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    try {
      const handled = await d.channels.handleWebhook(botId, "line", raw, req.headers["x-line-signature"] as string | undefined);
      if (!handled) {
        // LINE's "Verify" button posts here and wants a 200. When the bot exists but LINE isn't connected (or is
        // paused) yet, say OK and drop the event, so the console's check passes whichever order the owner sets
        // things up in. Nothing is processed: without the channel secret the signature can't be checked.
        if (d.bots.get(botId)) {
          console.warn(`[line:${botId}] webhook received, but LINE isn't connected or is paused for this bot; ignored`);
          return res.json({ ok: true, connected: false });
        }
        return res.status(404).json({ ok: false, error: "no bot with this id" });
      }
      res.json({ ok: true });
    } catch (err) {
      // 400 makes LINE retry; a bad signature is never worth retrying, so say 401.
      const badSig = /signature/i.test((err as Error).message);
      res.status(badSig ? 401 : 500).json({ ok: false, error: (err as Error).message });
    }
  });

  // WhatsApp Cloud API (Meta). GET is the one-time subscription check when the owner saves the callback URL in the
  // Meta app; POST carries messages signed with X-Hub-Signature-256 over the raw body. WhatsApp must be connected
  // in the dashboard first: the verify token and app secret live there.
  app.get("/webhook/whatsapp/:botId", (req, res) => {
    const botId = String(req.params.botId);
    const result = d.channels.verifyWhatsAppSubscription(botId, req.query as Record<string, unknown>);
    if (result === false) {
      if (d.bots.get(botId)) return res.status(503).type("text/plain").send("WhatsApp isn't connected for this bot yet: connect it in the Mochi dashboard, then verify again");
      return res.status(404).type("text/plain").send("no bot with this id");
    }
    if (result === null) return res.status(403).type("text/plain").send("verify token doesn't match the one saved in Mochi");
    res.type("text/plain").send(result);
  });
  app.post("/webhook/whatsapp/:botId", express.raw({ type: "*/*", limit: "3mb" }), async (req, res) => {
    const botId = String(req.params.botId);
    const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    try {
      const handled = await d.channels.handleWebhook(botId, "whatsapp", raw, req.headers["x-hub-signature-256"] as string | undefined);
      if (!handled) {
        if (d.bots.get(botId)) {
          // 200 so Meta doesn't keep retrying (and eventually switch the webhook off) while the owner finishes setup.
          console.warn(`[whatsapp:${botId}] webhook received, but WhatsApp isn't connected or is paused for this bot; ignored`);
          return res.json({ ok: true, connected: false });
        }
        return res.status(404).json({ ok: false, error: "no bot with this id" });
      }
      res.json({ ok: true });
    } catch (err) {
      const badSig = /signature/i.test((err as Error).message);
      res.status(badSig ? 401 : 500).json({ ok: false, error: (err as Error).message });
    }
  });

  // QQ's HTTP callback (set on q.qq.com → 开发管理 → 回调配置). Same raw-body need: the Ed25519 signature
  // covers the exact bytes. The console's URL check (op 13) needs the AppSecret, so QQ must be connected first.
  app.post("/webhook/qq/:botId", express.raw({ type: "*/*", limit: "2mb" }), async (req, res) => {
    const botId = String(req.params.botId);
    const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    try {
      const handled = await d.channels.handleWebhook(
        botId,
        "qq",
        raw,
        req.headers["x-signature-ed25519"] as string | undefined,
        req.headers["x-signature-timestamp"] as string | undefined,
      );
      if (!handled) {
        if (d.bots.get(botId)) {
          console.warn(`[qq:${botId}] callback received, but QQ isn't connected or is paused for this bot; connect it in the dashboard first`);
          return res.status(503).json({ ok: false, error: "QQ isn't connected for this bot yet: connect it in the Mochi dashboard, then save the callback URL again" });
        }
        return res.status(404).json({ ok: false, error: "no bot with this id" });
      }
      res.json(handled.body ?? { op: 12, d: 0 });
    } catch (err) {
      const badSig = /signature/i.test((err as Error).message);
      res.status(badSig ? 401 : 400).json({ ok: false, error: (err as Error).message });
    }
  });

  // Custom channel callback (docs/custom-channel.md): the owner's bridge posts signed JSON here. Raw body, because
  // the HMAC covers the exact bytes. Async messages get 202 and the reply goes to the bridge's send URI.
  app.post("/webhook/custom/:botId", express.raw({ type: "*/*", limit: "12mb" }), async (req, res) => {
    const botId = String(req.params.botId);
    const raw = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
    try {
      const handled = await d.channels.handleWebhook(
        botId,
        "custom",
        raw,
        req.headers["x-mochi-signature"] as string | undefined,
        req.headers["x-mochi-timestamp"] as string | undefined,
      );
      if (!handled) {
        if (d.bots.get(botId)) return res.status(503).json({ ok: false, error: "the custom channel isn't connected or is paused for this bot" });
        return res.status(404).json({ ok: false, error: "no bot with this id" });
      }
      const body = (handled.body ?? { ok: true }) as Record<string, unknown>;
      res.status(body.accepted ? 202 : 200).json(body);
    } catch (err) {
      const status = (err as { status?: number }).status ?? 500;
      res.status(status).json({ ok: false, error: (err as Error).message });
    }
  });

  // A bot's backup carries its knowledge base, which can be bigger than an ordinary request.
  app.use("/api/admin/bots/:id/restore", express.json({ limit: "100mb" }));
  app.use(express.json({ limit: "25mb" }));

  app.get("/", (_req, res) => res.redirect("/dashboard/"));
  app.use("/dashboard", express.static(path.join(d.publicDir, "dashboard")));
  // Uploaded characters and peek pictures. Named by a hash of their bytes, so they never change.
  app.get("/widget/files/:id", async (req, res, next) => {
    try {
      const f = d.files && (await d.files.get(String(req.params.id)));
      if (!f) return res.status(404).end();
      res.setHeader("access-control-allow-origin", "*");
      res.setHeader("cache-control", "public, max-age=31536000, immutable");
      res.type(f.mime).send(f.data);
    } catch (err) {
      next(err);
    }
  });
  // Tarot card pictures (made ahead of time, shipped in the image). Public: chats and the widget link to them.
  app.use(
    "/tarot",
    express.static(path.join(d.publicDir, "tarot"), {
      maxAge: "30d",
      setHeaders: (r) => r.setHeader("access-control-allow-origin", "*"),
    }),
  );
  app.use("/widget", express.static(path.join(d.publicDir, "widget"), { setHeaders: (r) => r.setHeader("access-control-allow-origin", "*") }));
  app.get("/health", (_req, res) => res.json({ ok: true }));

  /**
   * Analytics loader for the dashboard pages.
   *
   * The measurement id comes from the environment, never from the HTML: a fork that deploys
   * Mochi must not silently report its traffic into someone else's property. With no id
   * configured this serves a comment, so the page can include the tag unconditionally.
   *
   * The dashboard is a hash-routed SPA, so a bare gtag("config") would only ever record the
   * landing view — hash changes are reported as page_view events. Cross-domain stitching relies on
   * GA_LINKER_DOMAINS below; it has to be set before the first hit.
   */
  app.get("/ga.js", (_req, res) => {
    const id = String(d.gaId ?? "").trim();
    // GA4 ids look like G-XXXXXXX; Universal Analytics (UA-) is tolerated for old properties.
    const valid = /^G-[A-Z0-9]{4,20}$/.test(id) || /^UA-\d{4,12}-\d{1,3}$/.test(id);
    res.type("application/javascript").set("cache-control", "public, max-age=300");
    if (!valid) return res.send("/* analytics off: set GA_MEASUREMENT_ID to a measurement id */\n");
    res.send(
      `(function(){var id=${JSON.stringify(id)};` +
        `var s=document.createElement("script");s.async=true;` +
        `s.src="https://www.googletagmanager.com/gtag/js?id="+encodeURIComponent(id);` +
        `document.head.appendChild(s);` +
        `window.dataLayer=window.dataLayer||[];window.gtag=function(){window.dataLayer.push(arguments)};` +
        // Before "js" and "config": gtag only applies a set to the hits queued after it.
        `gtag("set","linker",{domains:${JSON.stringify(GA_LINKER_DOMAINS)},"accept_incoming":true});` +
        `gtag("js",new Date());gtag("config",id,{anonymize_ip:true,send_page_view:true});` +
        `addEventListener("hashchange",function(){gtag("event","page_view",{page_path:location.pathname+location.hash})});` +
        `})();\n`,
    );
  });

  const widgetSnippet = (bot: BotSettings) =>
    `<script src="${d.publicUrl}/widget/widget.js" data-server="${d.publicUrl}" data-bot="${bot.id}" defer></script>`;

  // ── public: web chat widget ─────────────────────────────────────
  const hits = new Map<string, { n: number; reset: number }>();
  const widgetBot = (req: Request): BotSettings | undefined => {
    const id = req.params.botId ? String(req.params.botId) : "";
    return !id || id === "default" ? d.bots.defaultBot() : d.bots.get(id);
  };

  const widgetCors = (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    const bot = widgetBot(req);
    const allowed = bot?.channels.web.allowedOrigins ?? [];
    if (origin && (allowed.includes("*") || allowed.includes(origin))) {
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("vary", "origin");
      res.setHeader("access-control-allow-headers", "content-type");
      res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
    }
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  };

  const widgetConfig = (req: Request, res: Response) => {
    const bot = widgetBot(req);
    if (!bot) return res.status(404).json({ error: "bot not found" });
    const p = bot.persona;
    res.json({ enabled: bot.channels.web.enabled, name: p.name, avatar: p.avatar, color: p.color, description: p.description, greeting: p.greeting, character: widgetCharacter(bot) });
  };

  const widgetChat = async (req: Request, res: Response) => {
    const bot = widgetBot(req);
    if (!bot) return res.status(404).json({ error: "bot not found" });
    if (!bot.channels.web.enabled) return res.status(403).json({ error: "web chat is turned off" });
    const ip = req.ip ?? "unknown";
    const now = Date.now();
    const h = hits.get(ip);
    if (!h || h.reset < now) hits.set(ip, { n: 1, reset: now + 60_000 });
    else if (++h.n > 20) return res.status(429).json({ error: "slow down a little ~" });

    const sessionId = String(req.body?.sessionId ?? "").replace(/[^\w-]/g, "").slice(0, 64);
    const text = String(req.body?.text ?? "").slice(0, 4000);
    const image = typeof req.body?.image === "string" && /^data:image\/(png|jpe?g|gif|webp);base64,/.test(req.body.image) ? req.body.image : null;
    if (!sessionId || (!text && !image)) return res.status(400).json({ error: "sessionId and text or image are required" });

    // Who is this? A name they just gave ("my name is Alex") wins, then the one Mochi already knows for this
    // visitor, then one the site passed in (data-visitor-name), then "visitor".
    const known = (await d.store.getPerson(bot.id, "web", sessionId))?.displayName;
    const userName =
      statedName(text) ||
      (known && known !== "visitor" ? known : "") ||
      String(req.body?.name ?? "").replace(/[\r\n\t]/g, " ").trim().slice(0, 40) ||
      "visitor";

    const reply = await d.brain.handle({
      botId: bot.id,
      platform: "web",
      roomId: sessionId,
      roomName: "website chat",
      userId: sessionId,
      userName,
      text,
      images: image ? [{ url: image }] : [],
      isDirect: true,
      mentionsBot: true,
    });
    // A spoken reply rides along as a small mp3 data URL; if speech fails the text still goes out.
    let audio: string | undefined;
    if (reply?.speak) {
      try {
        audio = "data:audio/mpeg;base64," + (await reply.speak("mp3")).toString("base64");
      } catch (e) {
        console.error(`[web:${bot.id}] voice failed:`, (e as Error)?.message ?? e);
      }
    }
    const images = (reply?.images ?? []).map((i) => `/tarot/${i.name}`);
    res.json({ reply: reply?.text ?? "", name: bot.persona.name, visitor: userName, ...(audio ? { audio } : {}), ...(images.length ? { images } : {}) });
  };

  app.options(["/api/widget/chat", "/api/widget/:botId/chat", "/api/widget/:botId/config"], widgetCors);
  app.get("/api/widget/:botId/config", widgetCors, widgetConfig);
  app.post("/api/widget/:botId/chat", widgetCors, widgetChat);
  app.post("/api/widget/chat", widgetCors, widgetChat); // v0.1 snippets without data-bot → first bot

  // ── admin API (dashboard) ───────────────────────────────────────
  const admin = express.Router();
  // Slow down token guessing against the dashboard from a LAN/WAN neighbour.
  const auth = d.adminAuth ?? new AdminAuth({ envValue: d.adminToken });
  const authFails = new Map<string, { n: number; reset: number }>();
  const AUTH_WINDOW_MS = 10 * 60_000;
  const AUTH_MAX_FAILS = 20;
  /** Returns seconds to wait if this IP has too many wrong passwords/tokens, else 0. */
  const lockedFor = (ip: string, now = Date.now()) => {
    const rec = authFails.get(ip);
    return rec && rec.reset > now && rec.n >= AUTH_MAX_FAILS ? Math.ceil((rec.reset - now) / 1000) : 0;
  };
  const recordFail = (ip: string, now = Date.now()) => {
    const rec = authFails.get(ip);
    if (!rec || rec.reset <= now) authFails.set(ip, { n: 1, reset: now + AUTH_WINDOW_MS });
    else rec.n++;
    if (authFails.size > 2000) for (const [k, v] of authFails) if (v.reset <= now) authFails.delete(k);
  };
  const tooMany = (res: Response, wait: number) => {
    res.setHeader("retry-after", wait);
    return res.status(429).json({ error: "Too many wrong passwords. Try again later." });
  };

  // Sign-in for the dashboard. These three routes are the only admin-facing ones without a token.
  const authRoutes = express.Router();
  authRoutes.get("/state", (req, res) => {
    res.json({ setup: auth.needsSetup, local: isLocalRequest(req.socket.remoteAddress, req.headers) });
  });
  authRoutes.post("/setup", (req, res) => {
    const ip = req.ip ?? "unknown";
    const wait = lockedFor(ip);
    if (wait) return tooMany(res, wait);
    try {
      const { token, savedTo } = auth.setup(String(req.body?.password ?? ""));
      console.log(`[mochi] admin password set (hash saved in ${savedTo}). To reset it: npm run db -- reset-password (and empty ADMIN_TOKEN if it is set).`);
      res.json({ token });
    } catch (err) {
      if (err instanceof AuthError && err.status === 403) recordFail(ip);
      const status = err instanceof AuthError ? err.status : 500;
      res.status(status).json({ error: (err as Error).message });
    }
  });
  authRoutes.post("/login", (req, res) => {
    const ip = req.ip ?? "unknown";
    const wait = lockedFor(ip);
    if (wait) return tooMany(res, wait);
    if (auth.needsSetup) return res.status(409).json({ error: "setup" });
    const token = auth.login(String(req.body?.password ?? ""));
    if (!token) {
      recordFail(ip);
      return res.status(401).json({ error: "Wrong password" });
    }
    authFails.delete(ip);
    res.json({ token });
  });
  mountMcp(app, { store: d.store, bots: d.bots, channels: d.channels });
  app.use("/api/auth", authRoutes);

  admin.use((req, res, next) => {
    const ip = req.ip ?? "unknown";
    const wait = lockedFor(ip);
    if (wait) return tooMany(res, wait);
    if (auth.needsSetup) return res.status(401).json({ error: "setup" });
    const bearer = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    if (!auth.checkBearer(bearer)) {
      recordFail(ip);
      return res.status(401).json({ error: "unauthorized" });
    }
    authFails.delete(ip);
    next();
  });
  const wrap =
    (fn: (req: Request, res: Response) => unknown) =>
    async (req: Request, res: Response) => {
      try {
        await fn(req, res);
      } catch (err) {
        if (!res.headersSent) res.status(400).json({ error: networkHint(err) });
      }
    };
  const botOr404 = (req: Request, res: Response): BotSettings | undefined => {
    const bot = d.bots.get(String(req.params.id));
    if (!bot) res.status(404).json({ error: "bot not found" });
    return bot;
  };

  // Flatkey key
  let modelCache: { at: number; models: FlatkeyModel[] } | null = null;
  const flatkeyStatus = () => {
    const dash = d.secrets.flatkeyApiKey;
    const key = dash ?? d.envFlatkeyKey;
    return {
      bound: d.flatkey.hasKey(),
      source: dash ? "dashboard" : d.envFlatkeyKey ? "env" : null,
      masked: maskKey(key),
      keysUrl: flatkeyUrl("keys", "local_deploy", "dashboard_api_key"),
    };
  };
  admin.get("/flatkey", (_req, res) => res.json(flatkeyStatus()));
  admin.put("/flatkey", async (req, res) => {
    const key = String(req.body?.apiKey ?? "").trim();
    if (!key || key.length < 10 || /\s/.test(key)) return res.status(400).json({ error: "That doesn't look like an API key." });
    try {
      const models = await d.flatkey.listModels(key);
      d.secrets.setFlatkeyApiKey(key);
      d.flatkey.setApiKey(key);
      modelCache = { at: Date.now(), models };
      res.json({ ...flatkeyStatus(), models: models.length });
    } catch (err) {
      const status = (err as { status?: number }).status;
      res.status(400).json({
        error:
          status === 401 || status === 403
            ? "Flatkey rejected this key. Check that you copied the whole key and that it's active."
            : `Couldn't verify the key: ${networkHint(err)}`,
      });
    }
  });
  admin.delete("/flatkey", (_req, res) => {
    d.secrets.setFlatkeyApiKey(undefined);
    d.flatkey.setApiKey(d.envFlatkeyKey);
    modelCache = null;
    res.json(flatkeyStatus());
  });

  admin.get("/models", async (_req, res) => {
    try {
      if (!modelCache || Date.now() - modelCache.at > 5 * 60_000) modelCache = { at: Date.now(), models: await d.flatkey.listModels() };
      res.json({ models: modelCache.models });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message, models: [] });
    }
  });

  // Overview: all bots
  const botSummary = async (b: BotSettings) => ({
    id: b.id,
    mode: b.mode,
    persona: { name: b.persona.name, avatar: b.persona.avatar, color: b.persona.color, description: b.persona.description },
    features: b.features,
    knowledge: { enabled: b.knowledge.enabled, strict: b.knowledge.strict, docs: await d.knowledge.count(b.id) },
    channels: [
      ...d.channels.status(b.id).map((c) => ({ platform: c.platform, bound: c.bound, running: c.running })),
      { platform: "web", bound: true, running: b.channels.web.enabled },
    ],
    tokensToday: await d.store.tokensToday(b.id),
    budget: b.limits.dailyTokenBudget,
    ...(await d.store.counts(b.id)),
  });

  admin.get("/overview", wrap(async (_req, res) => {
    res.json({
      flatkey: flatkeyStatus(),
      whyFlatkey: {
        ...WHY_FLATKEY,
        keysUrl: flatkeyUrl("keys", "dashboard", "why_card"),
        homeUrl: flatkeyUrl("home", "dashboard", "why_card"),
        badgeUrl: flatkeyUrl("home", "dashboard", "sidebar_badge"),
      },
      publicUrl: d.publicUrl,
      tokensToday: await d.store.tokensToday(),
      presets: Object.entries(PRESETS).map(([id, p]) => ({ id, label: p.label, blurb: p.blurb, avatar: p.settings.persona?.avatar })),
      supportedFileTypes: SUPPORTED_FILE_TYPES,
      bots: await Promise.all(d.bots.list().map(botSummary)),
    });
  }));

  admin.get(
    "/storage",
    wrap(async (_req, res) => {
      if (!d.storageReport) return res.status(404).json({ error: "not available" });
      res.json(await d.storageReport());
    }),
  );

  admin.get("/pricing", (_req, res) => res.json({ pricing: d.bots.pricing }));
  admin.put("/pricing", (req, res) => res.json({ pricing: d.bots.setPricing(req.body?.pricing) }));

  admin.get("/usage", wrap(async (req, res) => {
    const days = Math.min(90, Math.max(1, Number(req.query.days) || 7));
    const since = daysAgo(days - 1);
    const botId = req.query.bot ? String(req.query.bot) : undefined;
    const pricing = d.bots.pricing;
    const rows = (await d.store.usageSince(since, botId)).map((r) => {
      const p = pricing[r.model];
      return { ...r, estCost: p ? (r.promptTokens * p.inputPerM + r.completionTokens * p.outputPerM) / 1e6 : null };
    });
    res.json({ since, rows, byDay: await d.store.usageByDay(since, botId) });
  }));

  // Bots CRUD
  admin.post(
    "/bots",
    wrap((req, res) => {
      const preset = (String(req.body?.preset ?? "blank") in PRESETS ? req.body.preset : "blank") as PresetId;
      const name = req.body?.name ? String(req.body.name).slice(0, 40) : undefined;
      if (d.bots.list().length >= 50) throw new Error("That's a lot of bots! The limit is 50 per server.");
      res.json({ bot: d.bots.create(preset, { name }) });
    }),
  );

  admin.get("/bots/:id", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (!bot) return;
    res.json({
      bot,
      summary: await botSummary(bot),
      channels: d.channels.status(bot.id),
      widgetSnippet: widgetSnippet(bot),
      personaPrompt: buildPersonaPrompt(bot.persona),
    });
  }));

  admin.put(
    "/bots/:id",
    wrap(async (req, res) => {
      const bot = botOr404(req, res);
      if (!bot) return;
      const before = bot.persona.description;
      const tzBefore = JSON.stringify([bot.schedule.timezone, bot.schedule.chatTimezones]);
      const updated = d.bots.update(bot.id, req.body ?? {});
      if (updated.persona.description !== before) void d.channels.syncProfile(updated).catch(() => {});
      if (JSON.stringify([updated.schedule.timezone, updated.schedule.chatTimezones]) !== tzBefore) await d.scheduler?.reschedule(bot.id);
      res.json({ bot: updated, personaPrompt: buildPersonaPrompt(updated.persona) });
    }),
  );

  admin.delete(
    "/bots/:id",
    wrap(async (req, res) => {
      const bot = botOr404(req, res);
      if (!bot) return;
      d.bots.delete(bot.id); // throws if it's the last one
      await d.scheduler?.removeBot(bot.id);
      await d.channels.stopBot(bot.id);
      d.secrets.deleteBot(bot.id);
      await d.store.forgetBot(bot.id);
      await d.knowledge.deleteBot(bot.id);
      res.json({ ok: true });
    }),
  );

  /** Preview the persona prompt for unsaved edits. */
  admin.post("/bots/:id/persona-preview", (req, res) => {
    const bot = botOr404(req, res);
    if (!bot) return;
    const draft = sanitize(deepMerge(structuredClone(bot), { persona: req.body?.persona ?? {} }) as BotSettings);
    res.json({ prompt: buildPersonaPrompt(draft.persona) });
  });

  /**
   * Hear a voice before saving it: speaks a short line with the unsaved voice settings (or the saved ones).
   * Returns audio/mpeg, or a JSON error with Flatkey's message so the dashboard can show what went wrong.
   */
  admin.post(
    "/bots/:id/voice-preview",
    wrap(async (req, res) => {
      const bot = botOr404(req, res);
      if (!bot) return;
      const draft = sanitize(deepMerge(structuredClone(bot), { voice: req.body?.voice ?? {} }) as BotSettings);
      if (!draft.voice.model) return res.status(400).json({ error: "Enter a TTS model first." });
      const text = speakableText(String(req.body?.text ?? "") || bot.persona.greeting || `Hi, I'm ${bot.persona.name}!`, 300);
      try {
        const audio = await d.flatkey.speech({ model: draft.voice.model, voice: draft.voice.voice, input: text || "Hello!", format: "mp3", speed: draft.voice.speed });
        res.type("audio/mpeg").send(audio);
      } catch (e) {
        res.status(502).json({ error: (e as Error).message });
      }
    }),
  );

  /**
   * Upload a custom website character: kind "model" takes a .livliv file (its cover picture becomes the
   * peek picture), kind "peek" a PNG, JPG, WebP or GIF. Returns the server paths to put in the persona.
   */
  admin.post(
    "/bots/:id/character/:kind",
    express.raw({ type: () => true, limit: MAX_MODEL_BYTES }),
    wrap(async (req, res) => {
      const bot = botOr404(req, res);
      if (!bot) return;
      if (!d.files) return res.status(503).json({ error: "Uploads aren't available on this server." });
      const data = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!data.length) return res.status(400).json({ error: "The file is empty." });
      const url = (id: string) => `/widget/files/${id}`;
      if (req.params.kind === "model") {
        let info: ReturnType<typeof inspectLivliv>;
        try { info = inspectLivliv(data); } catch (err) { return res.status(400).json({ error: (err as Error).message }); }
        const model = url(await d.files.put(data, "livliv"));
        const peek = info.cover ? url(await d.files.put(info.cover.data, info.cover.ext)) : "";
        return res.json({ model, peek, name: info.name });
      }
      if (req.params.kind === "peek") {
        const ext = pictureType(data);
        if (!ext) return res.status(400).json({ error: "Use a PNG, JPG, WebP or GIF picture." });
        if (data.length > MAX_PICTURE_BYTES) return res.status(413).json({ error: "Keep the picture under 3 MB." });
        return res.json({ peek: url(await d.files.put(data, ext)) });
      }
      res.status(404).json({ error: "unknown upload" });
    }),
  );

  // Channels
  const isChannel = (p: string): p is ChannelPlatform => (CHANNEL_PLATFORMS as string[]).includes(p);
  admin.put(
    "/bots/:id/channels/:platform",
    wrap(async (req, res) => {
      const bot = botOr404(req, res);
      if (!bot) return;
      const p = String(req.params.platform);
      if (!isChannel(p)) throw new Error("unknown platform");
      res.json({ channel: await d.channels.bind(bot.id, p, req.body ?? {}) });
    }),
  );
  admin.delete(
    "/bots/:id/channels/:platform",
    wrap(async (req, res) => {
      const bot = botOr404(req, res);
      if (!bot) return;
      const p = String(req.params.platform);
      if (!isChannel(p)) throw new Error("unknown platform");
      res.json({ channel: await d.channels.unbind(bot.id, p) });
    }),
  );

// Knowledge base
  /**
   * Upload-time translation. Retrieval is per-script, so a document written in one language
   * answers nobody writing in another; translating once at upload makes every conversation
   * find a passage in its own language. Opt-in per bot (knowledge.translate) because it costs
   * a model call per language per upload.
   */
  const translateUpload = async (
    bot: BotSettings,
    title: string,
    text: string,
    source: "text" | "file" | "url",
    sourceRef: string,
  ) => {
    if (!bot.knowledge.translate || !d.flatkey.hasKey()) return [] as KnowledgeDoc[];
    const model = bot.knowledge.translateModel || bot.models.memory;
    const from = detectDocLang(text);
    const added: KnowledgeDoc[] = [];
    for (const lang of missingLanguages(from)) {
      try {
        const out = await translateDocument(d.flatkey, model, text, lang);
        await d.store.recordUsage(bot.id, "translate", model, out.promptTokens, out.completionTokens);
        added.push(
          await d.knowledge.addDocument(bot.id, `${title} [${lang}]`, source, sourceRef ? `${sourceRef}#${lang}` : `auto:${lang}`, out.text),
        );
      } catch (err) {
        console.log(`[knowledge:${bot.id}] translation to ${lang} failed: ${(err as Error).message}`);
      }
    }
    return added;
  };

  admin.get("/bots/:id/knowledge", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (bot) res.json({ docs: await d.knowledge.listDocs(bot.id) });
  }));
  admin.get("/bots/:id/knowledge/:docId", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (!bot) return;
    const doc = await d.knowledge.getDoc(bot.id, Number(req.params.docId));
    if (!doc) return res.status(404).json({ error: "document not found" });
    res.json({ doc, text: (await d.knowledge.docText(bot.id, doc.id)).slice(0, 20_000) });
  }));
  admin.post(
    "/bots/:id/knowledge/text",
    wrap(async (req, res) => {
      const bot = botOr404(req, res);
      if (!bot) return;
      const text = String(req.body?.text ?? "");
      const title = String(req.body?.title ?? "").trim() || text.trim().split("\n")[0].slice(0, 60) || "Note";
      const doc = await d.knowledge.addDocument(bot.id, title, "text", "", text);
      res.json({ doc, translations: await translateUpload(bot, title, text, "text", "") });
    }),
  );
  admin.post(
    "/bots/:id/knowledge/file",
    wrap(async (req, res) => {
      const bot = botOr404(req, res);
      if (!bot) return;
      const filename = String(req.body?.filename ?? "").slice(0, 200);
      const b64 = String(req.body?.data ?? "").replace(/^data:[^,]*,/, "");
      if (!filename || !b64) throw new Error("filename and data are required");
      const text = await extractFileText(filename, Buffer.from(b64, "base64"));
const title = filename.replace(/\.[a-z0-9]+$/i, "");
      const doc = await d.knowledge.addDocument(bot.id, title, "file", filename, text);
      res.json({ doc, translations: await translateUpload(bot, title, text, "file", filename) });
    }),
  );
  admin.post(
    "/bots/:id/knowledge/url",
    wrap(async (req, res) => {
      const bot = botOr404(req, res);
      if (!bot) return;
      const page = await fetchUrlText(String(req.body?.url ?? ""));
const doc = await d.knowledge.addDocument(bot.id, page.title, "url", page.url, page.text);
      res.json({ doc, translations: await translateUpload(bot, page.title, page.text, "url", page.url) });
    }),
  );
  // ── scheduled messages ──
  const scheduleView = (bot: BotSettings, t: ScheduledTask) => ({ ...t, timezone: tzOf(bot, t), when: describeWhen(t, tzOf(bot, t)) });
  admin.get("/bots/:id/schedules", (req, res) => {
    const bot = botOr404(req, res);
    if (!bot || !d.scheduler) return bot && res.json({ schedules: [] });
    res.json({ schedules: d.scheduler.list(bot.id).map((t) => scheduleView(bot, t)) });
  });
  /**
   * Chats a scheduled message can go to, with names a person recognises. Several platforms give no
   * group name (QQ groups only have an id) or only a user id for private chats, so the label is built
   * from who talks there (the dashboard shows "Private chat with Boyuan", "QQ group with Boyuan, Sam +2 · …2DB").
   * Website conversations are left out: a visitor can't be sent anything later.
   */
  admin.get("/bots/:id/schedule-targets", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (!bot) return;
    const rooms = (await d.store.listRooms(bot.id)).filter((r) => r.platform !== "web");
    const people = new Map((await d.store.listPeople(bot.id)).map((p) => [`${p.platform}:${p.userId}`, p.displayName]));
    const targets = await Promise.all(
      rooms.map(async (r) => {
        const who = await d.store.roomParticipants(bot.id, r.platform, r.roomId);
        const name = (u: { userId: string; userName: string }) => people.get(`${r.platform}:${u.userId}`) || u.userName || u.userId.slice(-6);
        const bare = r.roomId.replace(/^(group|c2c|channel|dm):/, "");
        const isDirect =
          /^(c2c|dm):/.test(r.roomId) ||
          (who.length <= 1 && (who[0]?.userId === r.roomId || who[0]?.userId === bare || /^\d+$/.test(r.roomId)));
        const genericTitle = !r.title || /^(qq group|qq guild channel|group [\w-]{1,8}|room [\w-]{1,8})$/i.test(r.title) || r.title === r.roomId;
        const names = isDirect
          ? [who[0] ? name(who[0]) : people.get(`${r.platform}:${bare}`) || bare.slice(-6)]
          : who.slice(0, 3).map(name);
        return {
          platform: r.platform,
          roomId: r.roomId,
          isDirect,
          /** The platform's own name for the chat, when it has a real one. */
          title: !isDirect && !genericTitle ? r.title : "",
          names,
          more: Math.max(0, who.length - 3),
          idTail: bare.slice(-4),
          lastActive: r.updatedAt,
        };
      }),
    );
    res.json({ targets });
  }));
  admin.post("/bots/:id/schedules", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (!bot || !d.scheduler) return;
    const b = req.body ?? {};
    const at = b.atLocal ? parseLocal(String(b.atLocal), chatTimezone(bot, String(b.platform ?? ""), String(b.roomId ?? ""))) : b.at;
    try {
      const t = await d.scheduler.add(bot.id, { ...b, at, createdBy: "dashboard" });
      res.json({ schedule: scheduleView(bot, t) });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  }));
  admin.patch("/bots/:id/schedules/:sid", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (!bot || !d.scheduler) return;
    const b = req.body ?? {};
    const cur = d.scheduler.get(bot.id, String(req.params.sid));
    const tz = cur ? tzOf(bot, cur) : bot.schedule.timezone;
    const patch = { ...b, ...(b.atLocal ? { at: parseLocal(String(b.atLocal), tz) } : {}) };
    try {
      res.json({ schedule: scheduleView(bot, await d.scheduler.update(bot.id, String(req.params.sid), patch)) });
    } catch (e) {
      res.status(400).json({ error: (e as Error).message });
    }
  }));
  admin.delete("/bots/:id/schedules/:sid", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (!bot || !d.scheduler) return;
    res.json({ ok: await d.scheduler.remove(bot.id, String(req.params.sid)) });
  }));
  admin.post("/bots/:id/schedules/:sid/run", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (!bot || !d.scheduler) return;
    try {
      res.json({ sent: await d.scheduler.runNow(bot.id, String(req.params.sid)) });
    } catch (e) {
      res.status(502).json({ error: (e as Error).message });
    }
  }));

  admin.delete("/bots/:id/knowledge/:docId", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (!bot) return;
    await d.knowledge.deleteDoc(bot.id, Number(req.params.docId));
    res.json({ ok: true });
  }));
  /** Try retrieval without spending tokens. */
  admin.post("/bots/:id/knowledge/test", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (!bot) return;
    res.json({ hits: await d.knowledge.search(bot.id, String(req.body?.question ?? ""), bot.knowledge.maxChunks) });
  }));

  // Backup: one file with what a bot remembers, its knowledge base and its settings (no tokens or keys).
  admin.get(
    "/bots/:id/backup",
    wrap(async (req, res) => {
      const bot = botOr404(req, res);
      if (!bot) return;
      const { id: _id, createdAt: _c, ...settings } = bot;
      const backup = {
        format: "mochi-backup",
        version: 1,
        createdAt: new Date().toISOString(),
        bot: { id: bot.id, name: bot.persona.name, settings },
        memory: await d.store.exportBot(bot.id),
        knowledge: await d.knowledge.exportBot(bot.id),
      };
      const slug = bot.persona.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || bot.id;
      res.setHeader("content-disposition", `attachment; filename="mochi-${slug}-${backup.createdAt.slice(0, 10)}.json"`);
      res.json(backup);
    }),
  );
  admin.post(
    "/bots/:id/restore",
    wrap(async (req, res) => {
      const bot = botOr404(req, res);
      if (!bot) return;
      const b = req.body?.backup;
      if (!b || b.format !== "mochi-backup" || typeof b.version !== "number") throw new Error("That isn't a Mochi backup file.");
      if (b.version > 1) throw new Error("This backup was made by a newer Mochi. Update Mochi first.");
      if (req.body?.settings && b.bot?.settings && typeof b.bot.settings === "object") {
        const { id: _i, createdAt: _c, ...settings } = b.bot.settings;
        d.bots.update(bot.id, settings);
      }
      const memory = await d.store.importBot(bot.id, b.memory ?? {});
      const docs = await d.knowledge.importBot(bot.id, b.knowledge ?? []);
      res.json({ ok: true, ...memory, docs });
    }),
  );

  // Memory
  admin.get("/bots/:id/memory", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (bot) res.json({ people: await d.store.listPeople(bot.id), rooms: await d.store.listRooms(bot.id) });
  }));
  admin.delete("/bots/:id/memory/people/:platform/:userId", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (!bot) return;
    await d.store.forgetPerson(bot.id, req.params.platform as Platform, String(req.params.userId));
    res.json({ ok: true });
  }));
  admin.delete("/bots/:id/memory/rooms/:platform/:roomId", wrap(async (req, res) => {
    const bot = botOr404(req, res);
    if (!bot) return;
    await d.store.forgetRoom(bot.id, req.params.platform as Platform, String(req.params.roomId));
    res.json({ ok: true });
  }));

  /** Try a bot from the dashboard without connecting any platform. */
  admin.post(
    "/bots/:id/test-chat",
    wrap(async (req, res) => {
      const bot = botOr404(req, res);
      if (!bot) return;
      const text = String(req.body?.text ?? "").slice(0, 4000);
      const image = typeof req.body?.image === "string" && req.body.image.startsWith("data:image/") ? req.body.image : null;
      if (!text && !image) throw new Error("text required");
      const started = Date.now();
      const reply = await d.brain.handle({
        botId: bot.id,
        platform: "web",
        roomId: "dashboard-playground",
        roomName: "dashboard playground",
        userId: "dashboard-admin",
        userName: String(req.body?.name ?? "admin").slice(0, 40),
        text,
        images: image ? [{ url: image }] : [],
        isDirect: true,
        mentionsBot: true,
      });
      res.json({ reply, ms: Date.now() - started });
    }),
  );

  app.use("/api/admin", admin);
  return app;
}
