// English feature page at /tarot: Mochi can draw a tarot card and read it in chat.
// Localized homepages link here (hrefLang=en). There is no /zh|ja|pt copy of this page.
//
// Facts checked against src/abilities/tarot.ts (deck, 3-hour redraw, ~1 in 3 reversed, reading guide),
// src/core/bots.ts (features.tarot, off by default), src/core/brain.ts, the channel adapters
// (pictures on Telegram, Discord, Slack, QQ, LINE and the widget; LINE needs PUBLIC_URL)
// and the dashboard's Tarot toggle (public/dashboard/app.js).

/** The only URL for this page. */
export const TAROT_PATH = "/tarot";

/** Homepage banner and footer label, per locale. The link target is always TAROT_PATH. */
export const TAROT_ANNOUNCE = {
  en: { badge: "New", text: "Mochi can read tarot cards now.", link: "See it in action", footer: "Tarot readings" },
  zh: { badge: "新功能", text: "Mochi 现在会抽塔罗牌了。", link: "看看效果", footer: "塔罗牌占卜" },
  ja: { badge: "新機能", text: "Mochi がタロット占いをできるようになりました。", link: "デモを見る", footer: "タロット占い" },
  pt: { badge: "Novo", text: "A Mochi agora lê cartas de tarô.", link: "Ver como funciona", footer: "Leitura de tarô" },
} as const;

/** Cards shown in the small gallery (copied into website/public/tarot/). */
export const TAROT_GALLERY = [
  { file: "major-00-fool.jpg", name: "The Fool" },
  { file: "major-17-star.jpg", name: "The Star" },
  { file: "cups-03.jpg", name: "Three of Cups" },
  { file: "major-19-sun.jpg", name: "The Sun" },
  { file: "major-01-magician-reversed.jpg", name: "The Magician, reversed" },
] as const;

export const TAROT = {
  title: "AI Tarot Card Readings in Telegram, Discord and More · Mochi",
  description:
    "Mochi, the open-source AI chatbot, can now draw a tarot card and read it for you right in the chat. All 78 cards are illustrated in Mochi's anime style, upright and reversed, and each reading follows your question. Works on Telegram, Discord, Slack, QQ, LINE and your website.",
  eyebrow: "New in Mochi",
  h1Lines: ["Ask Mochi for a card.", "Get a tarot reading."],
  lead:
    "Say \"draw me a card\" or ask a question, and Mochi pulls a tarot card, sends its picture and reads it for you in a few warm sentences. It happens in the chat app you already use, for you or for anyone in your group.",
  runsOn: "Reads on",
  nav: { demo: "Demo", how: "How it works", deck: "The deck", setup: "Turn it on", faq: "FAQ", cta: "Get started" },
  heroCta: "Turn on tarot",
  demoCta: "See the demo",
  guideCta: "Full setup guide",
  deployCta: "Deploy on Railway",
  keyCta: "Get a Flatkey key",
  githubCta: "View on GitHub",
  demo: {
    h2: "What it looks like in Telegram",
    sub: "One message in, one card and one reading out.",
    shotAlt:
      "Telegram chat with Mochi: the user writes \"Taro card for me!\", Mochi sends an illustrated Three of Cups card with three anime girls raising golden cups, then starts the reading: \"Three of Cups, upright, a Cups card, so it's about feelings and people.\"",
    caption: "A real draw in Telegram: the Three of Cups, upright.",
    points: [
      { t: "The card comes first", b: "Mochi sends the card's picture, then the reading under it, as a reply to the message that asked." },
      { t: "A reading, not a description", b: "She names the card, says whether it is upright or reversed, and ties its meaning to your day or your question." },
      { t: "Something to do today", b: "Each reading ends with one small step you can take in the next few hours and a one-line affirmation." },
    ],
  },
  how: {
    h2: "How a reading works",
    sub: "Plain chat. No commands to learn.",
    items: [
      { icon: "💬", t: "Ask in your own words", b: "\"Mochi, pull a card for me\", \"What's my card today?\" or \"Should I take the new job?\" all work, in any language Mochi speaks." },
      { icon: "🃏", t: "A card is drawn", b: "A random card from the full 78-card deck. About one in three comes up reversed." },
      { icon: "🔮", t: "She reads it for your question", b: "Love, friends, work, study, money, a decision, or just the mood of the day. A reversed card is read as something to notice and adjust, not as bad news." },
      { icon: "⏳", t: "One card every 3 hours", b: "Asking again sooner shows the same card, so nobody fishes for a better one. Mochi just looks at it from another angle." },
    ],
  },
  deck: {
    h2: "78 cards, drawn in Mochi's style",
    sub:
      "The Major Arcana and all four suits, each illustrated in pastel anime art with Mochi as the figure on the card, plus a reversed version of every card.",
    note:
      "The pictures ship with Mochi, so no image is generated while you chat. A reading costs the same as any other reply.",
    printed: "Have the printed Mochi Tarot deck? Photograph the cards you drew and Mochi reads them.",
    printedCta: "Read your cards",
  },
  groups: {
    h2: "Fun in groups, too",
    body: [
      "In a Discord server or a Telegram group, anyone can ask for their own card, and each person keeps their own draw for 3 hours.",
      "You can also ask for a card for a friend in the chat. Mochi reads it for them by name.",
    ],
  },
  setup: {
    h2: "Turn it on in your Mochi",
    sub: "Tarot is off until you switch it on, one bot at a time.",
    steps: [
      { t: "Run Mochi", b: "Install it on your computer or server, or deploy it on Railway. The setup guide on the homepage walks through it." },
      { t: "Connect a chat app", b: "Telegram, Discord, Slack, QQ, LINE or the chat widget on your website. On LINE, pictures need your server's public address (PUBLIC_URL)." },
      { t: "Switch on Tarot", b: "In the dashboard, open your bot's settings and turn on 🔮 Tarot. That's it: ask Mochi for a card." },
    ],
  },
  faq: {
    h2: "Questions",
    items: [
      {
        q: "Can Mochi really read tarot?",
        a: "Mochi draws a random card and gives a reading based on the card's traditional meaning and your question. Treat it like any tarot reading: a prompt for reflection and a bit of fun, not a prediction.",
      },
      {
        q: "Does it cost extra?",
        a: "No. Mochi is free and open source. The card pictures are included, so a reading uses one normal chat reply from your model provider, the same as any other message.",
      },
      {
        q: "Which apps can it do readings in?",
        a: "Telegram, Discord, Slack, QQ, LINE and the chat widget on your own website. The card's picture is sent along with the reading in each of them.",
      },
      {
        q: "Why do I get the same card when I ask again?",
        a: "Each person gets one card every 3 hours. Asking sooner shows the card you already have, and Mochi goes deeper on it instead of drawing a new one.",
      },
      {
        q: "What does Mochi avoid saying?",
        a: "She keeps readings warm, even for cards like Death or The Tower, which she reads as change rather than disaster. She won't predict illness, money amounts, legal results or someone else's feelings, and she won't tell anyone to make a big decision because of a card.",
      },
      {
        q: "Can I turn it off?",
        a: "Yes. Tarot is off by default and is a single switch in each bot's settings in the dashboard.",
      },
    ],
  },
  final: {
    h2: "Give your Mochi a deck of cards",
    sub: "Set Mochi up once, switch on Tarot, and your friends can ask for a card any time.",
  },
} as const;
