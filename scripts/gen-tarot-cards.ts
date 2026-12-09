/**
 * Makes the tarot card pictures, once, ahead of time. Mochi never generates images while chatting:
 * it sends these files from public/tarot/, which is copied into the Docker image.
 *
 *   npm i --no-save sharp            # only needed for this script (resize + the upside-down copies)
 *   FLATKEY_API_KEY=fk-... npx tsx scripts/gen-tarot-cards.ts
 *
 * Options:
 *   --only=major-17-star,cups-01     just these cards (ids from src/abilities/tarot.ts)
 *   --force                          remake cards that already exist
 *   --model=gpt-image-2              any Flatkey image model that takes a reference picture
 *   --quality=medium                 low | medium | high
 *   --parallel=4                     cards made at the same time
 *
 * A card saved by hand as public/tarot/<id>.png (from an earlier test) is converted instead of generated.
 *
 * Every card uses Mochi's own picture (public/widget/characters/mochi-peek.webp) as the reference, so
 * she looks the same on all 78. Cards that already exist are skipped, so a run that stops halfway can
 * simply be started again. Each card is saved upright and upside down (for reversed draws).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TAROT_DECK, cardFile, type TarotCard } from "../src/abilities/tarot.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "public/tarot");
const reference = path.join(root, "public/widget/characters/mochi-peek.webp");

const arg = (name: string, fallback = "") => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const force = process.argv.includes("--force");
const only = arg("only").split(",").filter(Boolean);
const model = arg("model", "gpt-image-2");
const quality = arg("quality", "medium");
const parallel = Math.max(1, Number(arg("parallel", "4")) || 4);
const key = process.env.FLATKEY_API_KEY ?? "";
const baseUrl = (process.env.FLATKEY_BASE_URL || "https://router.flatkey.ai/v1").replace(/\/+$/, "");

const ROMAN = ["0", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI", "XVII", "XVIII", "XIX", "XX", "XXI"];

export function cardPrompt(card: TarotCard): string {
  const number = card.arcana === "major" ? Number(card.id.slice(6, 8)) : -1;
  const title = card.name.toUpperCase();
  return [
    `A tarot card illustration of "${card.name}" starring this exact character from the reference picture:`,
    `an anime girl with wavy pink and lavender hair, violet eyes, a little white mochi hair clip, wearing a lavender and pink hoodie.`,
    `Scene: Mochi ${card.scene}.`,
    `Ornate thin gold tarot card border on a deep navy background with tiny stars,`,
    number >= 0 ? `the roman numeral "${ROMAN[number]}" at the top and the title "${title}" in a banner at the bottom.` : `the title "${title}" in a banner at the bottom.`,
    `Cute pastel anime style, soft glowing light, clean lines, friendly and never scary.`,
    `The whole card is visible, upright, portrait orientation, no extra text, no watermark.`,
  ].join(" ");
}

async function loadSharp(): Promise<any> {
  try {
    return (await import("sharp" as string)).default;
  } catch {
    console.error("This script needs sharp to resize the pictures. Run:  npm i --no-save sharp");
    process.exit(1);
  }
}

async function generate(card: TarotCard, refDataUrl: string): Promise<Buffer> {
  const res = await fetch(`${baseUrl}/images/edits`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      prompt: cardPrompt(card),
      images: [{ image_url: refDataUrl }],
      size: "1024x1536",
      quality,
      output_format: "jpeg",
      n: 1,
    }),
    signal: AbortSignal.timeout(5 * 60_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Flatkey ${res.status}: ${text.slice(0, 300)}`);
  const item = JSON.parse(text)?.data?.[0];
  if (item?.b64_json) return Buffer.from(item.b64_json, "base64");
  if (item?.url) {
    const img = await fetch(item.url, { signal: AbortSignal.timeout(120_000) });
    if (!img.ok) throw new Error(`download ${img.status}`);
    return Buffer.from(await img.arrayBuffer());
  }
  throw new Error(`no image in the answer: ${text.slice(0, 200)}`);
}

async function main(): Promise<void> {
  if (!key) {
    console.error("Set FLATKEY_API_KEY first (the same key Mochi uses).");
    process.exit(1);
  }
  const sharp = await loadSharp();
  fs.mkdirSync(outDir, { recursive: true });
  const refDataUrl = `data:image/webp;base64,${fs.readFileSync(reference).toString("base64")}`;

  const todo = TAROT_DECK.filter((c) => (only.length ? only.includes(c.id) : true)).filter(
    (c) => force || !fs.existsSync(path.join(outDir, cardFile(c, false))) || !fs.existsSync(path.join(outDir, cardFile(c, true))),
  );
  console.log(`${todo.length} card(s) to make with ${model} (${quality}), ${parallel} at a time → ${path.relative(root, outDir)}/`);

  let done = 0;
  const failed: string[] = [];
  const queue = [...todo];
  await Promise.all(
    Array.from({ length: parallel }, async () => {
      for (let card = queue.shift(); card; card = queue.shift()) {
        for (let attempt = 1; ; attempt++) {
          try {
            // A picture already made (e.g. saved from an earlier test as public/tarot/<id>.png) is used as is, not paid for again.
            const saved = path.join(outDir, `${card.id}.png`);
            const raw = fs.existsSync(saved) ? fs.readFileSync(saved) : await generate(card, refDataUrl);
            const upright = await sharp(raw).resize(720, 1080, { fit: "cover" }).jpeg({ quality: 84, mozjpeg: true }).toBuffer();
            fs.writeFileSync(path.join(outDir, cardFile(card, false)), upright);
            fs.writeFileSync(path.join(outDir, cardFile(card, true)), await sharp(upright).rotate(180).jpeg({ quality: 84, mozjpeg: true }).toBuffer());
            console.log(`✓ ${++done}/${todo.length} ${card.name}`);
            break;
          } catch (e) {
            if (attempt >= 3) {
              failed.push(card.id);
              console.error(`✗ ${card.name}: ${(e as Error).message}`);
              break;
            }
            await new Promise((r) => setTimeout(r, 5000 * attempt));
          }
        }
      }
    }),
  );
  if (failed.length) {
    console.error(`\n${failed.length} failed. Run again to retry just those:\n  npx tsx scripts/gen-tarot-cards.ts --only=${failed.join(",")}`);
    process.exit(1);
  }
  console.log(`\nAll done. Commit public/tarot/ so the cards ship in the Docker image.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
