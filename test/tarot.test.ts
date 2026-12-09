import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REDRAW_MS, TAROT_DECK, TAROT_GUIDE, TarotDraws, cardContext, cardFile, drawCard, localDate, tarotPicture } from "../src/abilities/tarot.ts";
import { cardPrompt } from "../scripts/gen-tarot-cards.ts";
import { makeStack, msg } from "./helpers.ts";

test("tarot: the deck has all 78 cards, each with a unique file name", () => {
  assert.equal(TAROT_DECK.length, 78);
  assert.equal(TAROT_DECK.filter((c) => c.arcana === "major").length, 22);
  assert.equal(new Set(TAROT_DECK.map((c) => c.id)).size, 78);
  for (const c of TAROT_DECK) assert.match(cardFile(c, true), /^[a-z0-9-]+-reversed\.jpg$/);
  assert.equal(TAROT_DECK[17]!.id, "major-17-star");
  assert.equal(TAROT_DECK[22]!.name, "Ace of Wands");
  assert.equal(TAROT_DECK[77]!.name, "King of Pentacles");
  assert.match(cardPrompt(TAROT_DECK[17]!), /"XVII".*"THE STAR"/);
});

test("tarot: one card per person per day, a new one tomorrow", () => {
  const a = drawCard("mochi:discord:u1", "2026-12-09");
  assert.deepEqual(drawCard("mochi:discord:u1", "2026-12-09"), a, "same person, same day → same card");
  const week = ["10", "11", "12", "13", "14", "15", "16"].map((d) => drawCard("mochi:discord:u1", `2026-12-${d}`).card.id);
  assert.ok(new Set(week).size > 3, "the card changes from day to day");
  const people = Array.from({ length: 300 }, (_, i) => drawCard(`p${i}`, "2026-12-09"));
  const reversed = people.filter((p) => p.reversed).length;
  assert.ok(reversed > 60 && reversed < 140, `about a third reversed, got ${reversed}`);
});

test("tarot: a new card every 3 hours, the same card if asked sooner, kept across restarts", async () => {
  const saved = new Map<string, string>();
  const docs = { where: () => "memory", get: async (k: string) => saved.get(k), set: async (k: string, v: string) => void saved.set(k, v), delete: async () => {} } as any;
  let r = 0.11;
  const draws = new TarotDraws(docs, () => ((r = (r * 7.31 + 0.13) % 1), r));
  const t0 = Date.parse("2026-12-09T08:00:00Z");
  const first = await draws.draw("mochi:discord:u1", t0);
  assert.equal(first.repeat, false);
  const soon = await draws.draw("mochi:discord:u1", t0 + REDRAW_MS - 60_000);
  assert.equal(soon.repeat, true);
  assert.equal(soon.card.id, first.card.id);
  assert.equal(soon.reversed, first.reversed);
  assert.equal(soon.at, t0);
  await new Promise((res) => setTimeout(res, 10));
  // A restart keeps the draw.
  const again = await new TarotDraws(docs).draw("mochi:discord:u1", t0 + 60_000);
  assert.equal(again.card.id, first.card.id);
  // After 3 hours they draw again.
  const later = await draws.draw("mochi:discord:u1", t0 + REDRAW_MS);
  assert.equal(later.repeat, false);
  assert.equal(later.at, t0 + REDRAW_MS);
  // Other people have their own draws.
  assert.equal((await draws.draw("mochi:discord:u2", t0)).repeat, false);
});

test("tarot: the reading gets the card's structure and a method, not a picture description", () => {
  assert.match(cardContext(TAROT_DECK[13]!).arcana, /^Major Arcana 13/);
  const fiveOfCups = TAROT_DECK.find((c) => c.name === "Five of Cups")!;
  assert.deepEqual(cardContext(fiveOfCups), {
    arcana: "Minor Arcana — everyday matters",
    suit: "Cups (Water): feelings, love and friendship",
    stage: "Five: a challenge or friction to work through",
  });
  assert.match(cardContext(TAROT_DECK.find((c) => c.name === "Queen of Swords")!).stage!, /^Queen/);
  assert.match(TAROT_GUIDE, /Never describe what's drawn on the card/);
  assert.match(TAROT_GUIDE, /affirmation/);
});

test("tarot: the day follows the chat's time zone", () => {
  const t = Date.parse("2026-12-09T03:00:00Z");
  assert.equal(localDate("Asia/Tokyo", t), "2026-12-09");
  assert.equal(localDate("America/Los_Angeles", t), "2026-12-08");
});

test("tarot: missing pictures are skipped, present ones are found", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tarot-"));
  const star = TAROT_DECK[17]!;
  assert.equal(tarotPicture(star, false, dir), undefined);
  fs.writeFileSync(path.join(dir, cardFile(star, false)), "x");
  assert.equal(tarotPicture(star, false, dir)?.urlPath, "/tarot/major-17-star.jpg");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("tarot: the tool is only offered when turned on, and the card's picture rides with the reply", async () => {
  const s = await makeStack();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tarot-"));
  for (const c of TAROT_DECK) for (const r of [false, true]) fs.writeFileSync(path.join(dir, cardFile(c, r)), "jpg");
  Object.assign((s.brain as any).d, { tarotDir: dir, publicUrl: "https://mochi.example.com" });
  try {
    const off = await s.brain.handle(msg({ text: "what's my tarot today?", mentionsBot: true }));
    assert.ok(off && !off.images, "off by default: no tool, no picture");

    s.bots.update("mochi", { features: { tarot: true } });
    const r1 = await s.brain.handle(msg({ text: "what's my tarot today?", mentionsBot: true }));
    assert.match(r1!.text, /^Alice, your card is .*Next draw at \d\d:\d\d/);
    assert.equal(r1!.images?.length, 1);
    const img = r1!.images![0]!;
    assert.ok(img.file.startsWith(dir) && fs.existsSync(img.file));
    assert.equal(img.url, `https://mochi.example.com/tarot/${img.name}`);

    // Asking again within 3 hours gives the same card.
    const r2 = await s.brain.handle(msg({ text: "tarot again please?", mentionsBot: true }));
    assert.equal(r2!.images![0]!.name, img.name);
    assert.match(r2!.text, /\(repeat\)/);

    // A reading for someone else in the chat uses their card, whoever asks.
    await s.brain.handle(msg({ userId: "u2", userName: "Bob", text: "hi everyone" }));
    const forBob = await s.brain.handle(msg({ text: "tarot for Bob", mentionsBot: true }));
    const bobOwn = await s.brain.handle(msg({ userId: "u2", userName: "Bob", text: "my tarot?", mentionsBot: true }));
    assert.match(forBob!.text, /^Bob, /);
    assert.equal(forBob!.images![0]!.name, bobOwn!.images![0]!.name);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await s.close();
  }
});

test("tarot: every card ships with its picture, upright and reversed", () => {
  const missing = TAROT_DECK.flatMap((c) => [false, true].filter((r) => !tarotPicture(c, r)).map((r) => cardFile(c, r)));
  assert.deepEqual(missing, []);
});
