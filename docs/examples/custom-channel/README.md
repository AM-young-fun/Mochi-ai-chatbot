# Custom channel: sample payloads

Real requests for the [custom channel protocol](../../custom-channel.md), ready to copy or replay.

| File | Direction | What it shows |
| --- | --- | --- |
| `inbound-image-base64.json` | bridge → Mochi | A group message with a picture inline as base64 (`sample.png`, a 16×16 pink square), @-mentioning the bot |
| `inbound-image-url.json` | bridge → Mochi | A picture sent as a public URL, which Mochi downloads |
| `inbound-group-message.json` | bridge → Mochi | Group details: numeric ids, `mentions` (another member and the bot) and a `quote` of someone else's message |
| `outbound-image.json` | Mochi → bridge | Exactly what Mochi posts to the send image URI when a reply has a picture |
| `outbound-message.json` | Mochi → bridge | The text of the same reply, posted to the send message URI right after the picture |

Every request also carries these headers (the body is the exact JSON bytes sent):

```
Content-Type: application/json
X-Mochi-Timestamp: 1765450000000
X-Mochi-Signature: sha256=<hex HMAC-SHA256(secret, "1765450000000." + body)>
```

The outbound files are generated from the real adapter (`npx tsx scripts/custom-channel-mock.ts fixtures`), and
`test/custom-channel.test.ts` checks that they still match, so they can't drift from what Mochi sends.

## Try it end to end

1. Start the mock bridge. It checks Mochi's signature, prints each request and saves pictures, audio and video to
   `./mock-bridge-out/`:

   ```sh
   npx tsx scripts/custom-channel-mock.ts bridge --secret my-shared-secret-123
   ```

2. In the dashboard, set up the custom channel with the same secret. Use these URIs: send message
   `http://localhost:8787/message`, send image `http://localhost:8787/image`, send audio `http://localhost:8787/audio`
   and login `http://localhost:8787/login`.

3. Post a sample as the bridge would. The script signs it for you:

   ```sh
   npx tsx scripts/custom-channel-mock.ts send docs/examples/custom-channel/inbound-image-base64.json \
     --to http://localhost:3000/webhook/custom/<botId> --secret my-shared-secret-123
   ```

   Add `--sync` to get the reply back in the response instead of at the bridge.

To see a picture going out, turn on 🔮 Tarot for the bot and send a message such as "draw me a tarot card". The
card's JPEG arrives at the mock bridge and is saved in `mock-bridge-out/`.
