/**
 * Tarot: a card for each person, redrawn at most every 3 hours.
 *
 * The draw is random; each person's latest card is stored (the "tarot" document), so asking again
 * within 3 hours shows the same card instead of fishing for a better one.
 *
 * The pictures are made once, ahead of time, by scripts/gen-tarot-cards.ts and shipped in
 * public/tarot/ (so they are in the Docker image). No image is generated while chatting.
 * A card whose picture is missing is still read, just without the picture.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DocStore } from "../db/docs.ts";

type Suit = "wands" | "cups" | "swords" | "pentacles";

export interface TarotCard {
  /** File name stem, e.g. "major-17-the-star" or "cups-05". */
  id: string;
  name: string;
  arcana: "major" | "minor";
  /** Minor Arcana only. */
  suit?: Suit;
  /** 0–21 for the Major Arcana, 1–14 (Ace … King) for the Minor Arcana. */
  rank: number;
  upright: string;
  reversed: string;
  /** What the picture shows (Mochi plays the figure on the card). */
  scene: string;
}

const MAJOR: [string, string, string, string][] = [
  ["The Fool", "new beginnings, spontaneity, a leap of faith", "hesitation, recklessness, holding back", "stepping happily toward a cliff edge with a small bundle on a stick and a white flower, a little white dog at her heels, bright sun"],
  ["The Magician", "willpower, skill, making things happen", "scattered energy, untapped talent, tricks", "standing at a table with a cup, a wand, a sword and a coin, one hand raised to the sky, an infinity sign above her head, red roses around"],
  ["The High Priestess", "intuition, quiet knowing, mystery", "ignoring your gut, secrets, noise", "sitting calmly between a black pillar and a white pillar, a crescent moon at her feet, holding a scroll, a veil of pomegranates behind"],
  ["The Empress", "abundance, care, creativity", "neglecting yourself, smothering, creative block", "relaxing on plush cushions in a golden wheat field and forest, wearing a crown of twelve stars"],
  ["The Emperor", "structure, leadership, stability", "rigidity, control, stubbornness", "seated on a stone throne carved with ram heads, holding an ankh scepter, red mountains behind, looking very serious and cute"],
  ["The Hierophant", "tradition, learning, guidance", "breaking the rules, finding your own way", "as a gentle teacher on a throne between two pillars, two students kneeling before her, crossed keys at her feet"],
  ["The Lovers", "connection, harmony, choices from the heart", "imbalance, mixed signals, a hard choice", "under a radiant angel in the sky, standing in a garden with a partner silhouette, an apple tree and a tree of flames"],
  ["The Chariot", "drive, determination, victory", "lost direction, pushing too hard", "riding a chariot pulled by a black sphinx and a white sphinx, a starry canopy above, a city behind"],
  ["Strength", "courage, patience, gentle strength", "self-doubt, frayed nerves", "gently closing the jaws of a friendly lion, an infinity sign over her head, a crown of flowers"],
  ["The Hermit", "reflection, solitude, inner guidance", "loneliness, avoiding people", "on a snowy mountain peak in a grey cloak, holding a lantern with a glowing star inside"],
  ["Wheel of Fortune", "luck, cycles, a turning point", "a rough patch, resisting change", "sitting on a giant golden wheel with mystical letters, a sphinx on top, clouds and four winged creatures in the corners"],
  ["Justice", "fairness, truth, cause and effect", "unfairness, dodging responsibility", "seated between two pillars holding a sword upright and balanced golden scales"],
  ["The Hanged Man", "pause, surrender, a new view", "stalling, being stuck", "hanging upside down by one foot from a living tree, calm smile, a glowing halo around her head"],
  ["Death", "endings, transformation, letting go", "resisting change, clinging on", "in a dark hooded cloak riding a white horse, carrying a black banner with a white rose, a sunrise between two towers, gentle and not scary"],
  ["Temperance", "balance, moderation, patience", "excess, imbalance, rushing", "as an angel with soft wings, one foot in a pool, pouring water between two cups, an iris garden and a path to a sunrise"],
  ["The Devil", "temptation, habits, attachments", "breaking free, release", "as a cheeky little horned imp on a pedestal, two small figures loosely chained below who could slip free, playful not scary"],
  ["The Tower", "sudden change, revelation, shake-up", "avoiding disaster, fear of change", "watching a tall tower on a rocky peak struck by lightning, its crown flying off, sparks falling, dramatic but cute"],
  ["The Star", "hope, renewal, calm", "discouragement, lost faith", "kneeling by a calm pool under a big glowing star and seven small stars, pouring water from two jars"],
  ["The Moon", "dreams, intuition, the unclear", "confusion lifting, facing fears", "on a path between two towers under a big glowing moon, a dog and a wolf howling, a crayfish crawling from a pool"],
  ["The Sun", "joy, success, warmth", "a cloudy day, joy held back", "riding a white pony under a huge smiling sun, sunflowers behind a wall, holding a red banner, laughing"],
  ["Judgement", "awakening, a fresh call, reflection", "self-criticism, ignoring the call", "rising joyfully as an angel blows a trumpet from the clouds, a banner with a cross, mountains behind"],
  ["The World", "completion, wholeness, travel", "loose ends, almost there", "dancing inside a laurel wreath tied with red ribbons, holding two wands, four creatures in the corners of the sky"],
];

const SUITS = {
  wands: { name: "Wands", element: "Fire", theme: "energy, passion and action", prop: "wooden wands with green leaves" },
  cups: { name: "Cups", element: "Water", theme: "feelings, love and friendship", prop: "golden cups" },
  swords: { name: "Swords", element: "Air", theme: "thoughts, words and decisions", prop: "silver swords" },
  pentacles: { name: "Pentacles", element: "Earth", theme: "work, money, home and body", prop: "golden coins with a star" },
} as const;

const RANKS = ["Ace", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Page", "Knight", "Queen", "King"];

// [upright, reversed, scene] for each suit, Ace → King.
const MINOR: Record<Suit, [string, string, string][]> = {
  wands: [
    ["a spark of inspiration, a fresh start", "delays, lack of motivation", "looking up in wonder as a hand from a cloud offers her one sprouting wand, hills and a castle below"],
    ["planning, looking ahead, big plans", "fear of the unknown, playing it safe", "on a castle wall holding a small globe, one wand in hand and another beside her, looking out to sea"],
    ["momentum, expansion, things taking off", "setbacks, slow progress", "on a cliff watching ships sail out, three wands planted beside her"],
    ["celebration, home, a happy milestone", "tension at home, a delayed party", "dancing with flowers under a garland hung between four wands, a castle behind"],
    ["friendly rivalry, competition, sparring", "avoiding conflict, tension", "playfully sparring with five friends' wands crossed in the air"],
    ["recognition, a win, confidence", "self-doubt, a quiet win", "riding a horse in a parade wearing a laurel wreath, six wands raised"],
    ["standing your ground, perseverance", "feeling overwhelmed, giving in", "on a hilltop holding one wand against six wands coming from below, determined"],
    ["speed, news, things moving fast", "waiting, frustration, slowing down", "watching eight wands zoom through a clear sky over a river"],
    ["resilience, one last push", "exhaustion, wanting to quit", "with a little bandage, leaning on a wand in front of eight wands like a fence, tired but brave"],
    ["a heavy load, responsibility", "letting go of burdens", "carrying ten wands in a big bundle toward a village, wobbling"],
    ["curiosity, exploring, a message of new ideas", "scattered ideas, impatience", "as a young explorer in a desert, holding one tall wand and gazing at it"],
    ["adventure, passion, rushing in", "impulsiveness, haste", "on a rearing horse with one wand, desert pyramids behind, wind in her hair"],
    ["confidence, warmth, determination", "jealousy, low energy", "on a throne with lions, holding a wand and a sunflower, a black cat at her feet"],
    ["vision, leadership, the big picture", "bossiness, high expectations", "on a throne decorated with lions and salamanders, holding a blooming wand"],
  ],
  cups: [
    ["new feelings, love, an open heart", "bottled-up feelings, emptiness", "smiling as a hand from a cloud holds out an overflowing golden cup over a lily pond, a dove above"],
    ["partnership, mutual attraction, connection", "a misunderstanding, imbalance", "toasting cups with a friend, a winged lion's head above"],
    ["friendship, celebration, community", "too much partying, feeling left out", "dancing in a circle with two friends, raising three cups, fruit and flowers around"],
    ["daydreaming, apathy, missing an offer", "noticing new chances", "sitting under a tree, arms crossed, three cups on the grass while a hand from a cloud offers a fourth"],
    ["disappointment, regret", "acceptance, moving on", "in a dark cloak looking at three spilled cups, two full cups standing behind her, a bridge to a house"],
    ["nostalgia, sweet memories, kindness", "living in the past", "giving a cup of white flowers to a small child in a sunny courtyard, six cups of flowers"],
    ["many choices, wishful thinking", "clarity, deciding", "looking up at seven cups floating in clouds, each holding a surprise: a castle, jewels, a wreath, a snake"],
    ["walking away, seeking something deeper", "fear of leaving, drifting", "walking away with a staff into the mountains under the moon, eight cups stacked behind"],
    ["contentment, a wish coming true", "smugness, an unmet wish", "sitting happily with arms crossed, nine cups lined up proudly behind her"],
    ["happiness, family, harmony", "tension at home", "with family arms raised under a rainbow of ten cups, a cosy house and river"],
    ["a sweet message, creative feelings", "moodiness, oversensitivity", "as a young page holding a cup with a tiny fish peeking out, by the sea"],
    ["romance, charm, following your heart", "moody, unrealistic", "on a calm white horse holding out a cup like an offering, a stream nearby"],
    ["compassion, calm, intuition", "giving too much, insecurity", "on a throne at the sea's edge holding an ornate closed cup, gentle waves"],
    ["emotional balance, kindness, diplomacy", "bottled emotions, moodiness", "on a throne floating on a choppy sea, holding a cup, calm while a ship sails by"],
  ],
  swords: [
    ["clarity, a breakthrough, the truth", "confusion, mixed messages", "gasping as a hand from a cloud holds a sword up through a golden crown over mountains"],
    ["a stalemate, a hard choice", "information overload, indecision", "sitting blindfolded by the sea holding two crossed swords, a crescent moon above"],
    ["heartache, sad news", "healing, forgiveness", "holding a pillow with a heart pierced by three swords, rain clouds, a little sad but cared for"],
    ["rest, recovery, a pause", "restlessness, burnout", "napping peacefully on a stone bench in a chapel, three swords on the wall, one beneath her"],
    ["conflict, winning at a cost", "making up, letting go", "picking up swords on a windy beach as two friends walk away, a stormy sky"],
    ["moving on, a calmer place", "unfinished business, resistance", "in a small boat with six swords, being rowed across a river toward a calm shore"],
    ["sneaking, strategy, going it alone", "coming clean, a change of plan", "tiptoeing away from a camp carrying five swords, two left behind, a mischievous grin"],
    ["feeling stuck, self-limiting thoughts", "freedom, new perspective", "blindfolded with a loose ribbon, standing among eight swords stuck in the ground, but the way out is open"],
    ["worry, sleepless nights", "hope, letting fears go", "sitting up in bed holding her face, nine swords on the dark wall behind"],
    ["rock bottom, an ending", "recovery, the worst is over", "flopped dramatically on the grass, exhausted but fine, ten swords stuck in the ground around her like a little fence, a golden sunrise breaking, comic"],
    ["curiosity, new ideas, vigilance", "gossip, all talk", "as a young page standing on a windy hill holding a sword up, clouds swirling"],
    ["ambition, fast action, bold ideas", "rushing, recklessness", "charging on a white horse with sword raised, storm clouds and birds"],
    ["clear thinking, honesty, independence", "coldness, bitterness", "on a throne in the clouds holding a sword upright, one hand reaching out, a single bird above"],
    ["intellect, authority, truth", "manipulation, harshness", "on a throne with butterflies, holding a sword upright, wise expression"],
  ],
  pentacles: [
    ["a new opportunity, prosperity", "a missed chance, poor planning", "delighted as a hand from a cloud offers her a golden coin above a garden gate of roses"],
    ["juggling, balance, adaptability", "overwhelm, too much at once", "juggling two coins inside an infinity ribbon, ships riding big waves behind"],
    ["teamwork, skill, building", "poor teamwork, mediocrity", "carving three coins into a cathedral arch while two people watch and plan"],
    ["saving, security, holding on", "greed, letting go of control", "sitting on a little stool hugging one coin, one on her head and two under her feet, a city behind"],
    ["hard times, feeling left out", "recovery, help arriving", "walking through snow past a glowing church window with five coins, bundled up"],
    ["generosity, giving and receiving", "strings attached, debt", "holding scales and sharing coins with two kneeling people"],
    ["patience, long-term growth", "impatience, wasted effort", "leaning on a hoe, looking at a bush growing seven coins"],
    ["craft, practice, diligence", "perfectionism, no focus", "at a workbench carving coins, eight coins displayed, very focused"],
    ["independence, luxury, self-worth", "overwork, insecurity", "in a garden of grapevines with nine coins, a little falcon on her gloved hand"],
    ["wealth, family, lasting success", "money worries, family trouble", "under an archway with family and dogs, ten coins in a tree pattern"],
    ["study, a new skill, ambition", "procrastination, lack of progress", "as a young page in a green field holding up one coin and studying it"],
    ["routine, reliability, hard work", "boredom, being stuck", "on a still black horse holding a coin, plowed fields behind"],
    ["nurturing, practical care, home", "self-neglect, work-life imbalance", "on a throne in a garden holding a coin on her lap, a rabbit nearby"],
    ["abundance, security, generosity", "greed, stubbornness", "on a throne decorated with bulls and grapevines, holding a coin, a castle behind"],
  ],
};

export const TAROT_DECK: TarotCard[] = [
  ...MAJOR.map(([name, upright, reversed, scene], i) => ({
    id: `major-${String(i).padStart(2, "0")}-${name.toLowerCase().replace(/^the /, "").replace(/[^a-z]+/g, "-")}`,
    name,
    arcana: "major" as const,
    rank: i,
    upright,
    reversed,
    scene,
  })),
  ...(Object.keys(SUITS) as Suit[]).flatMap((suit) =>
    MINOR[suit].map(([upright, reversed, scene], i) => ({
      id: `${suit}-${String(i + 1).padStart(2, "0")}`,
      name: `${RANKS[i]} of ${SUITS[suit].name}`,
      arcana: "minor" as const,
      suit,
      rank: i + 1,
      upright: `${upright} (${SUITS[suit].theme})`,
      reversed,
      scene: `${scene}; ${SUITS[suit].prop} drawn clearly`,
    })),
  ),
];

/** public/tarot/, where the pre-made pictures live. */
export const TAROT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public/tarot");

export function cardFile(card: TarotCard, reversed: boolean): string {
  return `${card.id}${reversed ? "-reversed" : ""}.jpg`;
}

/** The local date ("2026-12-09") in a time zone. */
export function localDate(timeZone: string, now = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** How long a draw holds before the person can draw again. */
export const REDRAW_MS = 3 * 60 * 60_000;

export interface TarotDraw {
  card: TarotCard;
  reversed: boolean;
  /** When this card was drawn (ms). */
  at: number;
  /** True when it's the card they already drew less than REDRAW_MS ago. */
  repeat: boolean;
}

/**
 * Each person's latest draw. A new card can be drawn 3 hours after the last one; asking sooner shows
 * the same card. Kept in the "tarot" document so it survives restarts; entries older than a day are dropped.
 */
export class TarotDraws {
  private draws = new Map<string, { id: string; reversed: boolean; at: number }>();
  private loaded?: Promise<void>;
  private saving: Promise<void> = Promise.resolve();

  constructor(
    private readonly docs?: DocStore,
    private readonly random: () => number = Math.random,
  ) {}

  async draw(person: string, now = Date.now()): Promise<TarotDraw> {
    await this.load();
    const last = this.draws.get(person);
    const card = last && TAROT_DECK.find((c) => c.id === last.id);
    if (last && card && now - last.at < REDRAW_MS) return { card, reversed: last.reversed, at: last.at, repeat: true };
    const next = TAROT_DECK[Math.floor(this.random() * TAROT_DECK.length) % TAROT_DECK.length]!;
    // About one in three cards comes up reversed.
    const reversed = this.random() < 1 / 3;
    this.draws.set(person, { id: next.id, reversed, at: now });
    this.save(now);
    return { card: next, reversed, at: now, repeat: false };
  }

  private load(): Promise<void> {
    this.loaded ??= (async () => {
      try {
        const raw = await this.docs?.get("tarot");
        for (const [k, v] of Object.entries(raw ? JSON.parse(raw) : {})) {
          const d = v as { id?: unknown; reversed?: unknown; at?: unknown };
          if (typeof d.id === "string" && typeof d.at === "number") this.draws.set(k, { id: d.id, reversed: d.reversed === true, at: d.at });
        }
      } catch (e) {
        console.error("[tarot] could not read past draws:", (e as Error).message);
      }
    })();
    return this.loaded;
  }

  private save(now: number): void {
    for (const [k, v] of this.draws) if (now - v.at > 24 * 60 * 60_000) this.draws.delete(k);
    if (!this.docs) return;
    const json = JSON.stringify(Object.fromEntries(this.draws));
    const docs = this.docs;
    this.saving = this.saving.then(() => docs.set("tarot", json)).catch((e) => console.error("[tarot] save failed:", e?.message ?? e));
  }
}

/** A deterministic card for a seed and date (used for previews and tests). */
export function drawCard(seed: string, date: string): { card: TarotCard; reversed: boolean } {
  const h = crypto.createHash("sha256").update(`tarot|${seed}|${date}`).digest();
  const card = TAROT_DECK[h.readUInt32BE(0) % TAROT_DECK.length]!;
  // About one in three cards comes up reversed.
  return { card, reversed: h[4]! % 3 === 0 };
}

export interface TarotPicture {
  /** Absolute path on disk. */
  file: string;
  /** Path under the server, e.g. "/tarot/major-17-star.jpg". */
  urlPath: string;
  name: string;
}

export function tarotPicture(card: TarotCard, reversed: boolean, dir = TAROT_DIR): TarotPicture | undefined {
  const name = cardFile(card, reversed);
  const file = path.join(dir, name);
  return fs.existsSync(file) ? { file, urlPath: `/tarot/${name}`, name } : undefined;
}

/** Where a Major Arcana card sits on the Fool's journey (the big life lessons, 0–21). */
const JOURNEY = [
  "the very start of a journey",
  "having all the tools you need",
  "listening inward before acting",
  "nurturing and letting things grow",
  "building order and structure",
  "learning from tradition and teachers",
  "a choice made from the heart",
  "pushing forward with willpower",
  "quiet courage and self-control",
  "stepping back to find your own light",
  "a turn of the wheel: things are moving",
  "fairness and owning your choices",
  "a pause that changes how you see things",
  "one chapter closing so another can open",
  "finding the middle way",
  "noticing what has a hold on you",
  "a shake-up that clears the ground",
  "hope returning after a storm",
  "walking through uncertainty by intuition",
  "warmth, clarity and simple joy",
  "a wake-up call and a fresh start",
  "a cycle complete, ready for the next",
];

/** What each number means in the Minor Arcana (the same in every suit). */
const STAGE = [
  "",
  "Ace: a seed, a brand-new start",
  "Two: a choice, balance or partnership",
  "Three: first growth and teamwork",
  "Four: stability, a pause to consolidate",
  "Five: a challenge or friction to work through",
  "Six: harmony returning, give and take",
  "Seven: reflection, patience, testing your resolve",
  "Eight: movement, effort, mastery in progress",
  "Nine: nearly there, a high point or the last stretch",
  "Ten: a cycle completed, maybe a heavy load to set down",
  "Page: a student, curiosity, a message or new idea",
  "Knight: action and pursuit, sometimes too fast",
  "Queen: nurturing mastery, inner strength",
  "King: outer mastery, leadership, responsibility",
];

const FOCUS = ["general", "love", "friends", "work", "study", "money", "health", "decision"] as const;
export type TarotFocus = (typeof FOCUS)[number];

/** The structure behind a card, handed to the model so its reading has substance, not just keywords. */
export function cardContext(card: TarotCard): Record<string, string> {
  if (card.arcana === "major") {
    return {
      arcana: `Major Arcana ${card.rank} — a big life theme, not just today's mood`,
      lesson: JOURNEY[card.rank]!,
    };
  }
  const suit = SUITS[card.suit!];
  return {
    arcana: "Minor Arcana — everyday matters",
    suit: `${suit.name} (${suit.element}): ${suit.theme}`,
    stage: STAGE[card.rank]!,
  };
}

export const TAROT_TOOL = {
  type: "function" as const,
  function: {
    name: "tarot",
    description:
      "Draw a tarot card for someone. Each person can draw a new card every 3 hours; asking sooner shows the card they already have. " +
      "Use it when someone asks for a tarot reading, their fortune, or their card for today. The card's picture is sent with your reply.",
    parameters: {
      type: "object",
      properties: {
        for: { type: "string", description: "Name of the person the reading is for, if it's someone else in the chat. Leave empty for the person asking." },
        question: { type: "string", description: "Their question in their own words, if they asked one." },
        focus: {
          type: "string",
          enum: [...FOCUS],
          description: "The area the question is about; general when they just want their card for today.",
        },
      },
    },
  },
};

/** How the model should read the card. */
export const TAROT_GUIDE = [
  "Read the card in this order, in your own voice and their language, short enough for a chat (about 4–7 sentences):",
  "1. Name the card and say if it's reversed. Never describe what's drawn on the card (the girl, the colours, the objects): they can see the picture, and describing it is not a reading.",
  "2. Its core message today, from its meaning and its place in the deck (Major = a bigger life theme; for Minor cards combine the suit's area with the number's stage, e.g. Five of Cups = friction in feelings).",
  "3. Apply it to their focus or question. Love → how they connect and what they need; work/study → approach, timing, who to lean on; money → habits and choices, never amounts or outcomes; decision → what the card highlights about each path, but the choice stays theirs; general → the mood of the day and where to put their energy.",
  "4. One small, concrete thing they can do in the next few hours that fits the card.",
  "5. End with a one-line affirmation they can say to themselves to set their intention (e.g. \"I make room for what's growing\").",
  "Reversed means the card's energy is blocked, delayed, turned inward or overdone; read it as something to notice and adjust, never as the bad opposite.",
  "Keep it warm and encouraging, even for 'hard' cards like Death or The Tower (they mean change, not disaster). Never predict illness, death, money amounts, legal results or someone else's feelings as fact, and never tell anyone to make a big decision because of a card.",
  "If it's a repeat (they asked again before 3 hours passed), say it's still the same card and when they can draw again, then go deeper on a different angle instead of repeating yourself.",
  "If they ask about health, give the card's general mood and gently say a card can't speak to health. A tarot card is a mirror for reflection; if they ask whether it's real, say so kindly.",
].join("\n");
