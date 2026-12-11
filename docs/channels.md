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

| capability | meaning | discord | telegram | slack | qq | line | wechat | web |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `reply` | answer a specific message (quote / thread / passive) | ✅ | ✅ | ✅ | ✅ (needs `msg_id`) | ✅ | ✅ (customer service API) | ✅ |
| `send` | send without being asked (channel post, DM a person) | ✅ | ✅ | ✅ | ⚠️ quota-limited | ⚠️ monthly quota | ⚠️ 48-hour window | ✅ |
| `history` | backfill older messages from the platform API | ✅ | ❌ no API | ✅ | ❌ no API | ❌ no API | ❌ no API | n/a |
| `media` | download attachments for the vision model | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ (`data:` URL) |
| `threads` | keep replies in a thread | ✅ | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `typing` | typing indicator | ✅ | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ |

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

### WeChat (微信公众号)

Mochi talks to WeChat only through the official [Official Account platform](https://mp.weixin.qq.com/), never through
personal-account or reverse-engineered protocols (those break WeChat's terms and get accounts banned). It needs a
**verified Service Account** (认证服务号), because replies go out as customer service messages (客服消息).

| Piece | How it works |
| --- | --- |
| Login / auth | AppID + AppSecret → access token from `/cgi-bin/stable_token`, cached until 5 minutes before it expires, refreshed once on `40001`/`42001`. The server's IP must be on the account's IP whitelist. |
| Inbound callback | `GET /webhook/wechat/<botId>` answers the URL check (echostr); `POST` receives messages. Both are signed with the Token (`sha1` of sorted token/timestamp/nonce), stale timestamps are refused, and in safe mode the body is checked with `msg_signature` and AES-decrypted with the EncodingAESKey. |
| Send message | The webhook answers `success` at once (WeChat gives up after 5 s and retries), then the reply goes out through `/cgi-bin/message/custom/send`. Retried deliveries are answered once. |
| Send image | Uploaded with `/cgi-bin/media/upload?type=image` (temporary media), then sent by `media_id`, before the text. |
| Inbound media | Pictures are read from `PicUrl` (or `/cgi-bin/media/get`); voice uses WeChat's own transcription when 语音识别 is on. |

Limits to know: Official Accounts only have one-to-one chats; WeChat delivers customer service messages only within
48 hours of the person's last message (so scheduled messages to quiet chats are refused); and there is no history API.

## Envelope for every channel

All adapters normalize into `IncomingMessage` and hand it to the same `Brain.handle()`, so memory, personas,
knowledge, safety guards, flood control and cost accounting behave identically no matter where the message came
from. Anything that is not an image becomes a text note (`[sent a video (video/mp4)]`), so the model knows
something arrived instead of claiming it saw nothing.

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
| LINE, QQ guild channels, WeChat | Text only for now (LINE needs m4a audio from a public URL) |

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
