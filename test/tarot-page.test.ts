import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { TAROT, TAROT_ANNOUNCE, TAROT_GALLERY, TAROT_PATH } from "../website/lib/tarot.ts";
import { TAROT_DECK, REDRAW_MS } from "../src/abilities/tarot.ts";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

test("tarot page is one English route, announced on every homepage", () => {
  assert.equal(TAROT_PATH, "/tarot");
  assert.deepEqual(Object.keys(TAROT_ANNOUNCE), ["en", "zh", "ja", "pt"]);
  for (const a of Object.values(TAROT_ANNOUNCE)) for (const v of Object.values(a)) assert.ok(v.trim().length > 0);
  const landing = read("website/components/Landing.tsx");
  assert.match(landing, /TAROT_PATH/);
  assert.match(read("website/app/sitemap.xml/route.ts"), /tarotUrl/);
  assert.ok(!/\/(zh|ja|pt)\/tarot/.test(landing));
});

test("tarot page copy matches the feature", () => {
  const copy = JSON.stringify(TAROT);
  // Deck size and redraw window come from src/abilities/tarot.ts.
  assert.equal(TAROT_DECK.length, 78);
  assert.match(copy, /78/);
  assert.equal(REDRAW_MS, 3 * 60 * 60_000);
  assert.match(copy, /every 3 hours/);
  assert.match(copy, /off by default|off until you switch it on/i);
  // The site says "tarot", never the "taro" typo, outside the quoted demo message.
  assert.ok(!/\btaro\b/i.test(copy.replace(/Taro card for me!/g, "")));
  for (const c of TAROT_GALLERY) assert.ok(fs.existsSync(path.join(root, "website/public/tarot", c.file)), c.file);
  assert.ok(fs.existsSync(path.join(root, "website/public/tarot/telegram-demo.jpg")));
});
