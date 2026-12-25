# Custom channel protocol (version 2)

The custom channel connects a Mochi bot to any chat system you run yourself. You write a small **bridge**: it
talks to your chat system on one side and to Mochi on the other, over the plain HTTPS + JSON protocol below.
Mochi has no idea what is behind the bridge. It might be a support desk, a game server, an internal IM or a phone
gateway.

```
 your chat system  ⇄  your bridge  ── login / send message / image / audio / video ──▶  (URIs you give Mochi)
                                   ◀── callback: incoming messages ────────  POST /webhook/custom/<botId>
```

In the dashboard: **a bot → Channels → 🔌 Custom channel**. You give Mochi:

| Field | Required | What Mochi does with it |
| --- | :-: | --- |
| Send message URI | ✅ | POSTs every text reply and every message the bot starts itself (scheduled messages) |
| Send image URI | | POSTs pictures (e.g. tarot cards). Without it, replies are text only |
| Send audio URI | | POSTs voice replies (mp3) when the bot's voice replies are on. Without it, they're skipped |
| Send video URI | | POSTs video. Nothing in Mochi makes video yet, so this is ready for features that will |
| Login URI | | POSTs once when the channel starts, and again when a send answers `401` |
| Shared secret | ✅ | Signs every request in both directions (16+ characters, e.g. `openssl rand -hex 32`) |
| Name | | Only shown in the dashboard |

Mochi gives you the **callback URI**, `https://<your-mochi>/webhook/custom/<botId>`, shown in the setup steps.
One custom channel per bot. Make another bot for a second bridge.

Sample payloads, including inline and URL pictures and what Mochi sends back, are in
[examples/custom-channel](examples/custom-channel/), along with a mock bridge you can run locally.

## Signing (both directions)

Every request carries two headers:

```
X-Mochi-Timestamp: 1765450000000                 (milliseconds since the epoch)
X-Mochi-Signature: sha256=<hex HMAC-SHA256(secret, "<timestamp>.<raw body>")>
```

* **Mochi → bridge:** check the signature before trusting a request. It proves the request came from Mochi.
* **Bridge → Mochi:** sign the exact bytes you send. Mochi refuses requests with a bad signature, and requests whose
  timestamp is more than 5 minutes from its clock, with `401`.

```js
import crypto from "node:crypto";
const sign = (secret, ts, body) => "sha256=" + crypto.createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
```

Every body Mochi sends also has `"version": 2` and `"botId"`.

## Files: one shape for image, audio and video

Pictures, audio and video use the same object, in both directions:

```json
{ "data": "<base64>", "url": "https://…", "mimeType": "audio/ogg", "name": "note.ogg", "durationMs": 4200 }
```

Inbound, send either `data` or `url`. Outbound, Mochi always sends `data` and adds `url` when the file has a public
address. `durationMs` is optional and only describes the file.

## Mochi → bridge

All are `POST` with a JSON body. Answer any `2xx` for success. A JSON body is optional except for login.
Anything else is logged as a failed send. If you set a login URI and it returned a `token`, every request also
carries `Authorization: Bearer <token>`.

### Login (optional)

```json
{ "version": 2, "botId": "mochi", "type": "login", "callbackUrl": "https://mochi.example.com/webhook/custom/mochi" }
```

Answer:

```json
{ "ok": true, "token": "optional-bearer-token", "expiresIn": 7200, "account": { "id": "bot-42", "name": "Mochi on HelpDesk" } }
```

* `ok: true` is required. Anything else (or a non-2xx) means the login failed, and the dashboard shows your `error` field.
* `token` and `expiresIn` (seconds) are optional. Mochi logs in again a minute before the token expires, and once
  more whenever a send answers `401`.
* `account.name` is shown in the dashboard as "Live as …".
* `callbackUrl` tells the bridge where to deliver messages, so you don't have to paste it by hand. It is present when
  Mochi knows its public address (`PUBLIC_URL`).

### Send message

```json
{
  "version": 2, "botId": "mochi", "type": "message",
  "chat": { "id": "room-7", "kind": "group", "userId": "u-1" },
  "text": "Here's what I found…",
  "replyTo": "msg-123"
}
```

* `chat` echoes the chat of the message being answered. `kind` is `"dm"` or `"group"`. `userId` is the person.
* `replyTo` is the `id` of the message being answered. It is absent for messages the bot starts itself.
* Long replies are not split: cut them up in the bridge if your platform has a limit.

### Send image

```json
{
  "version": 2, "botId": "mochi", "type": "image",
  "chat": { "id": "room-7", "kind": "group", "userId": "u-1" },
  "image": { "name": "major-17-star.jpg", "mimeType": "image/jpeg", "data": "<base64>", "url": "https://mochi.example.com/tarot/major-17-star.jpg" },
  "replyTo": "msg-123"
}
```

Pictures are sent before the text of the same reply. `url` is included when the server has a public address.

### Send audio

```json
{
  "version": 2, "botId": "mochi", "type": "audio",
  "chat": { "id": "room-7", "kind": "group", "userId": "u-1" },
  "audio": { "name": "voice.mp3", "mimeType": "audio/mpeg", "data": "<base64>", "voice": true },
  "replyTo": "msg-123"
}
```

When the bot's voice replies are on (Persona → Voice replies), the spoken version of a reply follows its text.
`voice: true` marks a spoken reply, so the bridge can send it as a voice note rather than a file. It's always mp3:
convert it in the bridge if your platform wants another format (e.g. Opus or AMR). If the speech fails, Mochi only
logs it. The text has already gone out.

### Send video

```json
{
  "version": 2, "botId": "mochi", "type": "video",
  "chat": { "id": "room-7", "kind": "group", "userId": "u-1" },
  "video": { "name": "clip.mp4", "mimeType": "video/mp4", "data": "<base64>", "url": "https://…" },
  "replyTo": "msg-123"
}
```

Same shape as images. Mochi's chat replies don't make video today. The endpoint is part of the protocol so that
features that make video can use it without a protocol change.

## Bridge → Mochi (callback)

`POST /webhook/custom/<botId>` with a signed JSON body (up to 12 MB).

### Message

```json
{
  "type": "message",
  "id": "msg-123",
  "chat": { "id": "room-7", "kind": "group", "name": "Support team" },
  "sender": { "id": "u-1", "name": "Ana" },
  "text": "@Mochi how do refunds work?",
  "mentions": [{ "id": "mochi-bot", "isSelf": true }],
  "quote": { "id": "msg-120", "senderId": "u-2", "senderName": "Ben", "text": "I was charged twice" },
  "images": [{ "url": "https://cdn.example.com/a.png" }, { "data": "<base64>", "mimeType": "image/png" }],
  "audio": [{ "url": "https://cdn.example.com/n.ogg", "mimeType": "audio/ogg", "durationMs": 4200, "transcript": "how do refunds work?" }],
  "video": [{ "url": "https://cdn.example.com/c.mp4", "mimeType": "video/mp4", "caption": "the error I get" }],
  "files": [{ "url": "https://cdn.example.com/invoice.pdf", "name": "invoice.pdf", "mimeType": "application/pdf" }],
  "mentionsBot": true,
  "addressesOthers": false,
  "timestamp": 1765450000000,
  "replyMode": "async"
}
```

| Field | Required | Meaning |
| --- | :-: | --- |
| `id` | ✅ | Unique per chat (string or number). A repeated `id` is answered once (`{"ok":true,"duplicate":true}`), so retries are safe |
| `chat.id` | ✅ | Conversation id. Memory, history and schedules are kept per chat |
| `chat.kind` | | `"dm"` (default) or `"group"` |
| `sender.id` | ✅ | The **person's** own id, the same in every chat and every message (string or number). Never the group's id: memory, follow-ups and "who said what" all hang on it |
| `sender.name` | | What the bot calls them. In groups, send each member's name. Without one the bot sees `user <id>`. If two people in a group use the same name, the second gets their id appended, e.g. `Alex (#222222)` |
| `mentions` | | People @-mentioned in the text: `[{ "id", "name", "isSelf" }]`, where `isSelf: true` is the bot. Mochi swaps `@<id>` in the text for `@<name>`, and works out whether the bot or someone else is being addressed |
| `quote` | | The message this one replies to: `{ "id", "senderId", "senderName", "text", "isSelf" }`. The model sees `[replying to Ben: "…"]`. A quote of the bot (`isSelf`) counts as addressing it |
| `text` | | The message text |
| `images` | | Up to 4. A public `http(s)` URL, or inline base64 `data`. Mochi checks the bytes are really an image (max 8 MB). The vision model sees them |
| `audio` | | Up to 4 voice notes or audio files. If you pass a `transcript` (from your platform or your own STT), Mochi reads that. Otherwise give `url` or inline `data` (max 16 MB inline) and it listens when the bot answers (see [Voice messages and audio](channels.md#voice-messages-and-audio)) |
| `video` | | Up to 4 clips (`url` or inline `data`, max 16 MB inline; `durationMs` helps). The first one is watched when the bot answers (see [Videos](channels.md#videos)), and the `caption` is passed along as text |
| `files` | | Up to 4 documents (`url` or inline `data`, max 16 MB inline). Give each a `name` with its extension (`.pdf`, `.docx`, `.txt`, `.md`, `.csv`, `.json`, `.html`) or a `mimeType`. The first one is read when the bot answers (see [Documents](channels.md#documents-pdf-word-text)). Other kinds only show as a note |
| `mentionsBot` | | The bot was @-mentioned or replied to. If you leave it out, Mochi uses `mentions` / `quote`: `true` in a dm, or when the bot is mentioned or quoted. In groups the bot always answers a mention, and otherwise follows the bot's group settings |
| `addressesOthers` | | The message is aimed at someone else, so the bot stays out of it. If you leave it out, Mochi uses `mentions` / `quote`: someone other than the bot is mentioned or quoted |
| `replyMode` | | `"async"` (default) or `"sync"`, see below |

**Async (default):** Mochi answers `202 {"ok":true,"accepted":true}` at once, then sends the reply (if the bot has
one) to the send message URI.

**Sync:** Mochi holds the request until the bot has answered and returns the reply in the response. A model call
can take tens of seconds, so give the request a long timeout:

```json
{ "ok": true, "reply": { "text": "Refunds take 3–5 days…", "images": [{ "name": "…", "mimeType": "image/jpeg", "data": "<base64>" }], "audio": [{ "name": "voice.mp3", "mimeType": "audio/mpeg", "data": "<base64>", "voice": true }] } }
```

`"reply": null` means the bot chose to stay quiet, which is normal in groups. Messages the bot starts itself still
go to the send message URI, so it is required in both modes.

### Ping

```json
{ "type": "ping" }
```

Answer: `200 {"ok":true,"version":2,"bot":"mochi"}`. Use it to check the URI and the secret.

### Errors

| Status | Meaning |
| --- | --- |
| `400` | Not JSON, unknown `type`, or a message without `id` / `chat.id` / `sender.id` |
| `401` | Missing or bad signature, or a timestamp more than 5 minutes off |
| `404` | No bot with this id |
| `503` | The bot exists but its custom channel isn't connected or is paused |

## A minimal bridge (Node)

```js
import crypto from "node:crypto";
import express from "express";

const SECRET = process.env.MOCHI_SECRET;
const CALLBACK = "https://mochi.example.com/webhook/custom/mochi";
const sign = (ts, body) => "sha256=" + crypto.createHmac("sha256", SECRET).update(`${ts}.${body}`).digest("hex");
const app = express();

// Mochi → bridge: check the signature, then deliver to your platform.
const fromMochi = (handler) => [express.raw({ type: "*/*", limit: "50mb" }), (req, res) => {
  const ts = req.get("x-mochi-timestamp");
  if (req.get("x-mochi-signature") !== sign(ts, req.body.toString())) return res.sendStatus(401);
  handler(JSON.parse(req.body));
  res.json({ ok: true });
}];
const file = (f) => Buffer.from(f.data, "base64");
app.post("/mochi/message", ...fromMochi(({ chat, text }) => myPlatform.sendText(chat.id, text)));
app.post("/mochi/image", ...fromMochi(({ chat, image }) => myPlatform.sendImage(chat.id, file(image), image.mimeType)));
app.post("/mochi/audio", ...fromMochi(({ chat, audio }) => (audio.voice ? myPlatform.sendVoice : myPlatform.sendFile)(chat.id, file(audio), audio.mimeType)));
app.post("/mochi/video", ...fromMochi(({ chat, video }) => myPlatform.sendVideo(chat.id, file(video), video.mimeType)));

// Your platform → Mochi
myPlatform.on("message", async (m) => {
  const body = JSON.stringify({
    type: "message", id: m.id,
    chat: { id: m.room, kind: m.isGroup ? "group" : "dm" },
    sender: { id: m.user, name: m.userName },
    text: m.text, mentionsBot: m.mentionsMe,
    images: m.photos?.map((p) => ({ url: p.url })),
    audio: m.voice && [{ url: m.voice.url, mimeType: m.voice.mimeType, transcript: m.voice.transcript }],
    video: m.video && [{ url: m.video.url, mimeType: m.video.mimeType, caption: m.caption }],
  });
  const ts = String(Date.now());
  await fetch(CALLBACK, { method: "POST", headers: { "content-type": "application/json", "x-mochi-timestamp": ts, "x-mochi-signature": sign(ts, body) }, body });
});

app.listen(8080);
```

(Use a constant-time compare such as `crypto.timingSafeEqual` in production.)

## What the channel can do

`reply`, `send` and `media`. Incoming images go to the vision model, and incoming audio is read through its
transcript, or transcribed when there is none. Voice replies go to the send audio URI. The channel has no platform history: the bot remembers what it
received through the callback. There is no typing indicator and there are no threads.

## Changes

* **Audio without a `transcript`** is now transcribed by Mochi. No change needed in bridges.
* **v2.1:** `files` on callbacks: documents (PDF, Word, text) the bot reads. Optional; older bridges are unaffected.
* **v2:** `mentions` and `quote` on callbacks; numeric ids accepted; group members with the same name kept apart.
  Audio and video, both ways (`audio` / `video` in callbacks, plus send audio and send video URIs), and the
  shared file shape. Version 1 bridges keep working unchanged: they don't send the new fields and don't need the new
  URIs.
* **v1:** first version: login, send message, send image, callback, ping.
