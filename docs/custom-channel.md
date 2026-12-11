# Custom channel protocol (version 1)

The custom channel connects a Mochi bot to any chat system you run yourself. You write a small **bridge**: it
talks to your chat system on one side and to Mochi on the other, over the plain HTTPS + JSON protocol below.
Mochi has no idea what is behind the bridge. It might be a support desk, a game server, an internal IM or a phone
gateway.

```
 your chat system  ⇄  your bridge  ── send message / send image / login ──▶  (URIs you give Mochi)
                                   ◀── callback: incoming messages ────────  POST /webhook/custom/<botId>
```

In the dashboard: **a bot → Channels → 🔌 Custom channel**. You give Mochi:

| Field | Required | What Mochi does with it |
| --- | :-: | --- |
| Send message URI | ✅ | POSTs every text reply and every message the bot starts itself (scheduled messages) |
| Send image URI | | POSTs pictures (e.g. tarot cards). Without it, replies are text only |
| Login URI | | POSTs once when the channel starts, and again when a send answers `401` |
| Shared secret | ✅ | Signs every request in both directions (16+ characters, e.g. `openssl rand -hex 32`) |
| Name | | Only shown in the dashboard |

Mochi gives you the **callback URI**, `https://<your-mochi>/webhook/custom/<botId>`, shown in the setup steps.
One custom channel per bot. Make another bot for a second bridge.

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

Every body Mochi sends also has `"version": 1` and `"botId"`.

## Mochi → bridge

All are `POST` with a JSON body. Answer any `2xx` for success. A JSON body is optional except for login.
Anything else is logged as a failed send. If you set a login URI and it returned a `token`, every request also
carries `Authorization: Bearer <token>`.

### Login (optional)

```json
{ "version": 1, "botId": "mochi", "type": "login", "callbackUrl": "https://mochi.example.com/webhook/custom/mochi" }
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
  "version": 1, "botId": "mochi", "type": "message",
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
  "version": 1, "botId": "mochi", "type": "image",
  "chat": { "id": "room-7", "kind": "group", "userId": "u-1" },
  "image": { "name": "major-17-star.jpg", "mimeType": "image/jpeg", "data": "<base64>", "url": "https://mochi.example.com/tarot/major-17-star.jpg" },
  "replyTo": "msg-123"
}
```

Pictures are sent before the text of the same reply. `url` is included when the server has a public address.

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
  "images": [{ "url": "https://cdn.example.com/a.png" }, { "data": "<base64>", "mimeType": "image/png" }],
  "mentionsBot": true,
  "addressesOthers": false,
  "timestamp": 1765450000000,
  "replyMode": "async"
}
```

| Field | Required | Meaning |
| --- | :-: | --- |
| `id` | ✅ | Unique per chat. A repeated `id` is answered once (`{"ok":true,"duplicate":true}`), so retries are safe |
| `chat.id` | ✅ | Conversation id. Memory, history and schedules are kept per chat |
| `chat.kind` | | `"dm"` (default) or `"group"` |
| `sender.id` | ✅ | Person id. `sender.name` is what the bot calls them |
| `text` | | The message text |
| `images` | | Up to 4. A public `http(s)` URL, or inline base64 `data`. Mochi checks the bytes are really an image (max 8 MB) |
| `mentionsBot` | | The bot was @-mentioned or replied to. Defaults to `true` in a dm and `false` in a group. In groups the bot always answers a mention, and otherwise follows the bot's group settings |
| `addressesOthers` | | The message is aimed at someone else, so the bot stays out of it |
| `replyMode` | | `"async"` (default) or `"sync"`, see below |

**Async (default):** Mochi answers `202 {"ok":true,"accepted":true}` at once, then sends the reply (if the bot has
one) to the send message URI.

**Sync:** Mochi holds the request until the bot has answered and returns the reply in the response. A model call
can take tens of seconds, so give the request a long timeout:

```json
{ "ok": true, "reply": { "text": "Refunds take 3–5 days…", "images": [{ "name": "…", "mimeType": "image/jpeg", "data": "<base64>" }] } }
```

`"reply": null` means the bot chose to stay quiet, which is normal in groups. Messages the bot starts itself still
go to the send message URI, so it is required in both modes.

### Ping

```json
{ "type": "ping" }
```

Answer: `200 {"ok":true,"version":1,"bot":"mochi"}`. Use it to check the URI and the secret.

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
app.post("/mochi/message", express.raw({ type: "*/*" }), (req, res) => {
  const ts = req.get("x-mochi-timestamp");
  if (req.get("x-mochi-signature") !== sign(ts, req.body.toString())) return res.sendStatus(401);
  const { chat, text } = JSON.parse(req.body);
  myPlatform.send(chat.id, text);
  res.json({ ok: true });
});

// Your platform → Mochi
myPlatform.on("message", async (m) => {
  const body = JSON.stringify({ type: "message", id: m.id, chat: { id: m.room, kind: m.isGroup ? "group" : "dm" }, sender: { id: m.user, name: m.userName }, text: m.text, mentionsBot: m.mentionsMe });
  const ts = String(Date.now());
  await fetch(CALLBACK, { method: "POST", headers: { "content-type": "application/json", "x-mochi-timestamp": ts, "x-mochi-signature": sign(ts, body) }, body });
});

app.listen(8080);
```

(Use a constant-time compare such as `crypto.timingSafeEqual` in production.)

## What the channel can do

`reply`, `send` and `media` (incoming images go to the vision model). It has no platform history: the bot remembers
what it received through the callback. There is no typing indicator and there are no threads. Voice replies are not
sent.
