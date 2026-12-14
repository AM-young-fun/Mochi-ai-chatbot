// Server side of /tarot/reveal: checks the upload, limits how often one visitor can ask,
// and sends the photo to Flatkey's vision model. Nothing is stored.
//
// Environment (Vercel project settings):
//   TAROT_FLATKEY_API_KEY  Flatkey key the readings are billed to (falls back to FLATKEY_API_KEY). Without it the API answers 503.
//   TAROT_VISION_MODEL     vision model id, default gpt-6-luna (Mochi's default vision model, src/core/bots.ts).
//   TAROT_REVEAL_MAX_PER_DAY  readings per server instance per UTC day, default 500.
//   FLATKEY_BASE_URL       optional, for local testing against a mock (default https://router.flatkey.ai/v1).

import {
  MAX_QUESTION,
  SPREADS,
  buildRevealSystemPrompt,
  buildRevealUserText,
  parseRevealAnswer,
  type RevealErrorCode,
  type RevealResult,
  type Spread,
} from "./tarot-reveal";

const flatkeyUrl = () => `${(process.env.FLATKEY_BASE_URL?.trim() || "https://router.flatkey.ai/v1").replace(/\/+$/, "")}/chat/completions`;
const DEFAULT_MODEL = "gpt-6-luna";
/** The page shrinks photos to ~1600px JPEG (a few hundred KB); this leaves room for a PNG fallback. */
const MAX_BODY = 4 * 1024 * 1024;
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const PER_VISITOR = 6;
const WINDOW_MS = 10 * 60_000;

const STATUS: Record<RevealErrorCode, number> = {
  no_cards: 422,
  rate_limited: 429,
  too_large: 413,
  bad_image: 400,
  not_configured: 503,
  upstream: 502,
};

// Best effort: per server instance. Vercel's firewall rate limit is the real guard if this page gets busy.
const recent = new Map<string, number[]>();
let day = "";
let dayCount = 0;

function visitor(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

function allow(ip: string, now: number): boolean {
  const today = new Date(now).toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    dayCount = 0;
  }
  const max = Number(process.env.TAROT_REVEAL_MAX_PER_DAY) || 500;
  if (dayCount >= max) return false;
  const times = (recent.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (times.length >= PER_VISITOR) {
    recent.set(ip, times);
    return false;
  }
  times.push(now);
  recent.set(ip, times);
  if (recent.size > 5000) for (const [k, v] of recent) if (now - (v[v.length - 1] ?? 0) > WINDOW_MS) recent.delete(k);
  dayCount++;
  return true;
}

const fail = (code: RevealErrorCode) => Response.json({ error: code }, { status: STATUS[code], headers: { "Cache-Control": "no-store" } });

/** Only this site's pages may post here (browsers always send Origin on a cross-site POST). */
function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    return false;
  }
}

export async function revealPost(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return Response.json({ error: "forbidden" }, { status: 403 });
  const key = (process.env.TAROT_FLATKEY_API_KEY || process.env.FLATKEY_API_KEY || "").trim();
  if (!key) return fail("not_configured");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return fail("too_large");

  let body: { image?: unknown; question?: unknown; spread?: unknown };
  try {
    const raw = await req.text();
    if (raw.length > MAX_BODY) return fail("too_large");
    body = JSON.parse(raw);
  } catch {
    return fail("bad_image");
  }
  const image = typeof body.image === "string" ? body.image : "";
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(image);
  if (!m) return fail("bad_image");
  if ((m[2].length * 3) / 4 > MAX_IMAGE_BYTES) return fail("too_large");
  const question = typeof body.question === "string" ? body.question.slice(0, MAX_QUESTION) : "";
  const spread: Spread = SPREADS.some((s) => s.id === body.spread) ? (body.spread as Spread) : "auto";

  if (!allow(visitor(req), Date.now())) return fail("rate_limited");

  let result: RevealResult | null = null;
  try {
    const res = await fetch(flatkeyUrl(), {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.TAROT_VISION_MODEL?.trim() || DEFAULT_MODEL,
        temperature: 0.6,
        max_tokens: 1500,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: buildRevealSystemPrompt(spread) },
          {
            role: "user",
            content: [
              { type: "text", text: buildRevealUserText(question) },
              { type: "image_url", image_url: { url: image, detail: "high" } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(55_000),
    });
    if (!res.ok) {
      console.error("[tarot-reveal] flatkey", res.status, (await res.text()).slice(0, 300));
      return fail("upstream");
    }
    const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
    const content = data.choices?.[0]?.message?.content;
    result = typeof content === "string" ? parseRevealAnswer(content) : null;
  } catch (e) {
    console.error("[tarot-reveal]", (e as Error).message);
    return fail("upstream");
  }
  if (!result) return fail("upstream");
  if (!result.cards.length || !result.reading) return fail("no_cards");
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
