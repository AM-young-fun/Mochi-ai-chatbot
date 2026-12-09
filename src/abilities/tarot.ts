/**
 * Tarot: a card of the day for each person.
 *
 * The draw is deterministic: the same person gets the same card (and the same way up) all day in the
 * chat's time zone, however often they ask, and a new one tomorrow. Nothing is stored.
 *
 * The pictures are made once, ahead of time, by scripts/gen-tarot-cards.ts and shipped in
 * public/tarot/ (so they are in the Docker image). No image is generated while chatting.
 * A card whose picture is missing is still read, just without the picture.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface TarotCard {
  /** File name stem, e.g. "major-17-the-star" or "cups-05". */
  id: string;
  name: string;
  arcana: "major" | "minor";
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
  wands: { name: "Wands", theme: "energy, passion and action", prop: "wooden wands with green leaves" },
  cups: { name: "Cups", theme: "feelings, love and friendship", prop: "golden cups" },
  swords: { name: "Swords", theme: "thoughts, words and decisions", prop: "silver swords" },
  pentacles: { name: "Pentacles", theme: "work, money, home and health", prop: "golden coins with a star" },
} as const;
type Suit = keyof typeof SUITS;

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
    upright,
    reversed,
    scene,
  })),
  ...(Object.keys(SUITS) as Suit[]).flatMap((suit) =>
    MINOR[suit].map(([upright, reversed, scene], i) => ({
      id: `${suit}-${String(i + 1).padStart(2, "0")}`,
      name: `${RANKS[i]} of ${SUITS[suit].name}`,
      arcana: "minor" as const,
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

/** Today's card for one person: the same all day, a new one tomorrow. */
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

export const TAROT_TOOL = {
  type: "function" as const,
  function: {
    name: "tarot",
    description:
      "Draw today's tarot card for someone: a card of the day (same card all day for that person, a new one tomorrow). " +
      "Use it when someone asks for a tarot reading, their fortune, or their card for today. The card's picture is sent with your reply.",
    parameters: {
      type: "object",
      properties: {
        for: { type: "string", description: "Name of the person the reading is for, if it's someone else in the chat. Leave empty for the person asking." },
        question: { type: "string", description: "Their question or area of focus, if they gave one (love, work, today in general…)." },
      },
    },
  },
};

/** How the model should read the card. */
export const TAROT_GUIDE =
  "Give a short, warm reading in your own voice: name the card (and that it's reversed if it is), what it suggests for today, " +
  "and one small practical thing they could do. Tie it to their question if they gave one. Keep it gentle and encouraging, even for " +
  "'hard' cards like Death or The Tower (they mean change, not disaster). Never predict illness, death, money outcomes or legal results, " +
  "and never tell anyone to make a big decision because of a card; it's a mirror for reflection, not a fact. Don't describe the picture in detail: they can see it.";
