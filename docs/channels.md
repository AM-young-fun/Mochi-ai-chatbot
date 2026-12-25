# Channels: one contract, one factory

Every chat channel implements the same abstract class ([`src/core/channel.ts`](../src/core/channel.ts)) and is
built in one place ([`src/channels/factory.ts`](../src/channels/factory.ts)). Adding a platform means writing an
adapter that extends `ChannelAdapter` and adding one line to the builder map — no `if`-chains anywhere else.

## The contract

```ts
abstract class ChannelAdapter {
  abstract readonly platform: Platform;
  abstract readonly capabilities: ReadonlySet<ChannelCapability>;

  supports(cap: ChannelCapability): boolean;
  protected require(cap: ChannelCapability): void;   // throws UnsupportedCapability

  abstract start(): Promise<void>;
  abstract stop(): Promise<void>;
  abstract status(): { running: boolean; detail?: string };

  abstract replyTo(msg: IncomingMessage, text: string): Promise<void>;  // answer this message
  abstract sendTo(target: ChatTarget, text: string): Promise<void>;     // start a conversation

  async fetchHistory(target: ChatTarget, limit: number): Promise<HistoryMessage[]>;
}
```

`IncomingMessage.ref` carries the platform id of the message being answered, so `replyTo` quotes the right one
even when several messages are in flight (a per-room "last message" is a race; a test pins this down).

## Capabilities (what each platform can actually do)

| capability | meaning | discord | telegram | slack | qq | whatsapp | web |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `reply` | answer a specific message (quote / thread / passive) | ✅ | ✅ | ✅ | ✅ (needs `msg_id`) | ✅ | ✅ |
| `send` | send without being asked (channel post, DM a person) | ✅ | ✅ | ✅ | ⚠️ quota-limited | ⚠️ 24-hour window | ✅ |
| `history` | backfill older messages from the platform API | ✅ | ❌ no API | ✅ | ❌ no API | ❌ no API | n/a |
| `media` | download attachments for the vision model | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (`data:` URL) |
| `threads` | keep replies in a thread | ✅ | ❌ | ✅ | ❌ | ❌ | ❌ |
| `typing` | typing indicator | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ |

The matrix lives in `CAPABILITY_MATRIX` and a test asserts it never drifts from what the adapters declare.

### What that means for reading history

* `search_history` reads Mochi's own database first (every message the bot received), then asks the channel for
  older lines through `fetchHistory` when the platform has an API.
* **Discord / Slack**: full backfill — the bot can read a channel it was just added to.
* **Telegram**: the Bot API has no "read history" call at all, so only messages the bot witnessed exist.
* **QQ**: no history endpoint either, and in groups the bot only receives messages that @ it unless the group
  grants full-message events. Media and passive replies work, history does not. Events arrive over the WebSocket
  gateway and, when a callback URL is set on q.qq.com (`/webhook/qq/<botId>`, Ed25519-signed), over HTTP too;
  a message delivered both ways is handled once. The callback carries the same events, so it does not unlock
  messages QQ isn't sending: the group's own "获取群内全部消息" setting still decides that.

## WhatsApp (official Cloud API)

WhatsApp uses Meta's WhatsApp Business Platform Cloud API, the official way for a business number to run a bot.
No phone or WhatsApp app stays connected, and there is no ban risk from automation. What you need:

* a Meta developer app with the WhatsApp product, linked to a Meta business portfolio;
* a phone number registered to the Cloud API (it can't also be on the WhatsApp or WhatsApp Business app);
* a **permanent access token** from a system user (`whatsapp_business_messaging`, `whatsapp_business_management`),
  the **phone number ID**, the **app secret**, and a **verify token** you make up.

Connect it in the dashboard first, then in the Meta app set **WhatsApp → Configuration → Webhook** to
`https://<your-mochi>/webhook/whatsapp/<botId>` with the same verify token and subscribe to `messages`. Mochi
answers Meta's GET check with the challenge, checks `X-Hub-Signature-256` (HMAC-SHA256 with the app secret) on
every delivery, answers 200 right away and replies in the background, and handles a redelivered message once.

| | |
|---|---|
| Text | Both ways; long replies are split at 4096 characters. |
| Pictures | Incoming images (and their captions) go to the vision model; reply pictures are uploaded to `/media` and sent by id, so no public URL is needed. |
| Video | Watched when the bot answers, see [Videos](#videos). |
| Voice messages, audio files | Transcribed when the bot answers, see [Voice messages and audio](#voice-messages-and-audio). |
| Stickers, other files, locations | Become text notes. Voice replies go out as an mp3 audio message. |
| Read + typing | The message gets blue ticks and "typing…" while the model thinks. |
| Groups | Only groups made through Meta's Groups API (the business number creates them, people join by invite link). The sender is the participant; the room is `group_id`; the bot treats replies to it and @-mentions of its number as addressed to it, and @-mentions of other numbers as not. |
| History | None: the Cloud API has no history endpoint. |
| 24-hour rule | Free-form messages only reach someone who wrote in the last 24 hours. Replies are always inside it; scheduled messages to quiet chats are refused by WhatsApp (error 131047, explained in the log). |

## Custom channel

For any chat system without a built-in adapter, the **custom channel** connects a bot to a bridge you run. Mochi
posts replies (and pictures, and an optional login) to URIs you configure. Your bridge posts incoming messages to
`/webhook/custom/<botId>`. Both directions are JSON signed with a shared secret. The full protocol, with a minimal
bridge, is in [custom-channel.md](custom-channel.md).

## Envelope for every channel

All adapters normalize into `IncomingMessage` and hand it to the same `Brain.handle()`, so memory, personas,
knowledge, safety guards, flood control and cost accounting behave identically no matter where the message came
from. Anything that is not an image becomes a text note (`[sent a video (video/mp4)]`), so the model knows
something arrived instead of claiming it saw nothing.

## Videos

Every channel that receives video (Telegram, WhatsApp, LINE, Discord, Slack, QQ and the custom channel) hands the
clip to the brain without downloading it. Only when the bot decides to answer is the clip fetched, and only one
clip per answer:

1. A clip over **Largest video (MB)** (default 20) is never downloaded. The bot says it is too big.
2. A clip up to **Watch whole clips up to** (default 60 s) goes whole to the **video model** (default
   `gemini-3.5-flash` on Flatkey) as a `video_url` part. It watches the picture, listens to the sound, and writes
   a description.
3. A longer clip, or one the video model refuses, goes through ffmpeg: up to 6 stills for the vision model, and its
   sound as a small mp3 that the video model transcribes. Only the first **Look at long clips up to** seconds
   (default 300) are read.

The description or transcript goes into the normal reply's system prompt as data (never instructions), so the chat
model and persona answer as usual. Video-model calls are recorded as the `video` feature in usage and count toward
the daily budget. All of this is set per bot under Models & abilities → Videos; with no video model the bot reads
stills only. ffmpeg ships in the Docker image; without it, only step 2 works.

Telegram bots can't download files over 20 MB, whatever the cap says.

## Voice messages and audio

Every channel that receives audio (Telegram, WhatsApp, LINE, Discord, Slack, QQ and the custom channel) hands
recordings to the brain without downloading them. When the bot decides to answer, up to 3 per message are read:

1. A file over **Largest audio file (MB)** (default 20) is never downloaded. The bot says it is too big.
2. ffmpeg turns the first **Listen to recordings up to** seconds (default 600) into a small mono mp3. QQ's silk is
   decoded first. Without ffmpeg, mp3, wav, ogg and flac go to the model as they are, but only when they are not known
   to be over the limit.
3. The **listening model** (default `gemini-3.5-flash`, as an OpenAI-style `input_audio` part) writes down what is said.
4. The transcript replaces the `[sent a voice message]` note in the message and in the stored history, so the knowledge
   base, memory and follow-up questions treat it like typed text. Past 3,000 characters the full transcript is kept with
   the chat for 30 minutes, the way documents are.

In groups the decision to answer is made before listening, so saying the bot's name in a voice note doesn't call it.
Reply to one of its messages with the voice note instead. On Telegram you can also reply to anyone's voice note and
@-mention the bot, and it listens to that one.

When voice replies are set to "When someone asks", a voice message counts as asking. Calls are recorded as the `audio`
feature in usage and count toward the daily budget. Set per bot under Models & abilities → Voice messages and audio.
The website widget doesn't take recordings yet.

## Documents (PDF, Word, text)

Every channel that receives files (Telegram, WhatsApp, LINE, Discord, Slack, QQ and the custom channel) passes
PDF, Word (`.docx`) and text files (`.txt`, `.md`, `.csv`, `.json`, `.html`) to the brain without downloading them.
When the bot decides to answer, it fetches the first one and reads it:

1. A file over **Largest document (MB)** (default 20) is never downloaded. The bot says it is too big.
2. The text is pulled out on the server, with the same code as knowledge-base uploads (unpdf for PDF, mammoth for
   Word). No model call, so a normal PDF costs only the tokens of its text in the reply.
3. A PDF with almost no text (scanned pages or photos) goes to the **document model** (default `gemini-3.5-flash`,
   as an OpenAI-style `file` part) to read the pages. With no document model, or if it fails, the bot says it can't
   read a scanned PDF.
4. At most **Characters of a document per reply** (default 30,000) go into the system prompt, as data, never
   instructions. The bot says when it only saw the start.

The document stays with the chat for 30 minutes, so follow-up questions ("and what does page 3 say?") still have
its text, until someone sends another one. Document-model calls are recorded as the `document` feature in usage.
Set per bot under Models & abilities → Documents. The website widget doesn't take files yet.

## Voice replies (text-to-speech)

Set on the Persona page → Voice replies: never, when someone asks for a voice message, or every reply,
with a TTS model id from Flatkey (`/v1/audio/speech`, OpenAI-style). The text reply always goes out
first; the voice follows and a failure only logs.

| Channel | How it arrives |
| --- | --- |
| QQ (groups, private chats) | Voice message: PCM from Flatkey, encoded to silk, uploaded as `file_type: 3` |
| Telegram | Voice note (Ogg/Opus) |
| Discord | Audio attachment (Ogg/Opus) under the message it answers |
| Slack | mp3 in the thread; needs the `files:write` scope (reinstall the app after adding it) |
| Website widget | Plays once, with a 🔊 button to replay |
| Custom channel | mp3 posted to the send audio URI, after the text (see [custom-channel.md](custom-channel.md)) |
| WhatsApp | mp3 audio message after the text |
| LINE, QQ guild channels | Text only for now (LINE needs m4a audio from a public URL) |

## Scheduled messages

Dashboard → a bot → **Schedule**: one-time or repeating messages (every day, weekdays, weekly, or any
5-field cron), sent to a group or private chat the bot has already talked in. Times use the bot's time
zone (set on the same page). With "write it fresh each time" on, the bot writes each message in character
from the text as an instruction; otherwise it sends the text as is.

People ticked under "Who can schedule by chatting" can also do it in chat: "remind me at 10am to drink a
glass of water", "every weekday at 9 say good morning", "what reminders are there?", "cancel the water
reminder". For them the chat model gets three tools (schedule_message, list_scheduled_messages,
cancel_scheduled_messages) for the chat they are in; anyone else gets no tools and a polite no (the bot is told
not to pretend it will remind them).

Messages are sent through the channel's normal send, so platform limits apply: LINE push messages count
against the monthly quota, and QQ meters messages a bot starts itself (they can be refused). The website
widget can't receive them. A run more than an hour late (server was down) is skipped, not sent late.

### Time zone per chat

Each chat can have its own time zone (Schedule tab → "Time zone of each chat", or by chat with the
`set_chat_timezone` tool for people allowed to schedule). Scheduled messages, "remind me at 10am" and the
time the bot sees in its prompt all use the chat's zone; chats without one use the bot's default.

## Speaking up in groups

When the bot is called directly (an @-mention or a private chat) it always answers. When it is not (its name
came up, a follow-up after a mention, or a random chime-in) it first decides whether it has anything worth
adding, and stays quiet otherwise. In groups it is also told never to judge, mock or lecture people or take
sides in other people's arguments.

### Knowing when to stop

After an @-mention or its name, the bot may answer follow-ups for a while, decided mostly by free checks
before any model call: only messages from the people it was talking with, not ones that @-mention or reply to
someone else (channels set `addressesOthers`), and not bare acknowledgements ("ok", "lol", "哈哈", 👍). Each
follow-up answer multiplies the chance of the next by 0.6, and the first time the model chooses silence the
follow-up window closes until the bot is called again. LINE groups now also detect @-mentions of the bot.

## Tarot

Off by default. Turn it on under **Models & abilities → 🔮 Tarot**. The chat model then gets a `tarot` tool and uses it when someone asks for a reading ("Mochi, draw me a tarot card", "what does the card say about my interview?", "draw a card for Bob").

- **A new card every 3 hours.** The draw is random. Each person's latest card is stored (`tarot.json`, or the database), so asking again within 3 hours shows the same card with the time they can draw again, instead of fishing for a better one.
- **For someone else:** "a card for Bob" uses Bob's own current card, whoever asks.
- **A real reading, not a picture description.** With the card, the model gets its meaning (and the upright meaning when reversed, for contrast), its place in the deck (Major Arcana: the life lesson on the Fool's journey; Minor Arcana: the suit's element and area plus what the number or court rank means), and the focus of the question (love, friends, work, study, money, health, a decision or general). It reads in a fixed order: the card, its core message, what it means for their question, one small thing to do in the next few hours, and a one-line affirmation to set their intention. It's told never to describe the picture.
- **The picture goes with the reply,** before the text. Discord, Telegram, Slack (needs `files:write`) and QQ upload the file; LINE links to it, so it needs an https `PUBLIC_URL` (set automatically on Railway and Render). The website widget shows it above the answer.
- **No image generation while chatting.** All 78 cards (upright and upside down) ship in `public/tarot/`, which is copied into the Docker image.
- The model is told to keep readings gentle: "hard" cards mean change, not disaster, and it never predicts health, money amounts, legal results or someone else's feelings as fact.

To make or remake the pictures (Mochi stars in every card, using her own picture as the reference):

```sh
npm i --no-save sharp
FLATKEY_API_KEY=fk-... npx tsx scripts/gen-tarot-cards.ts            # skips cards that already exist
FLATKEY_API_KEY=fk-... npx tsx scripts/gen-tarot-cards.ts --only=major-17-star --force
```
