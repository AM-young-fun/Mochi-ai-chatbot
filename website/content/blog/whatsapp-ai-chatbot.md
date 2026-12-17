---
title: "WhatsApp AI Chatbot You Connect Through the Cloud API"
description: "A WhatsApp AI chatbot answers on a business number through the official Cloud API. Here is how to set one up with Mochi, what it costs, and WhatsApp limits."
published: "2026-12-14"
updated: "2026-12-17"
keywords: ["whatsapp ai chatbot","whatsapp chatbot","whatsapp bot","ai chatbot for whatsapp","whatsapp ai bot"]
---

A WhatsApp AI chatbot answers people who message your WhatsApp number. Some people want a bot that remembers them and chats in character. Others want one that answers from a help doc. You can host a WhatsApp AI chatbot yourself, on a computer or server you control, instead of renting a hosted bot platform.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you run on your own computer or a server. It connects to WhatsApp through Meta's official WhatsApp Business Platform Cloud API, set up from a web dashboard. The same bot can also join [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [Slack](/blog/ai-chatbot-for-slack), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot) or a [website chat widget](/blog/chatbot-widget). Model replies come from [Flatkey]({{flatkey}}), Mochi's only model provider. The software has no subscription fee. You pay for model usage, and for hosting if you want the bot online all day.

## What a WhatsApp AI chatbot can be

One number might belong to a small business that wants quick answers about hours, prices or policies from its own documents. Another might be a companion that remembers the person on the other side. Those are different setups in Mochi, not different products.

If the main job is answering from documents, start from the Q&A / support bot preset. That path is in the [knowledge base chatbot](/blog/knowledge-base-chatbot) post, and the [AI chatbot for small business](/blog/ai-chatbot-for-small-business) post covers everyday customer questions. If you want a companion you own, with a personality you write and a memory you can inspect, start from the companion preset and see the [self-hosted AI companion](/blog/own-your-ai-companion) post. Either one can live on WhatsApp.

Mochi is not one of the AIs that Meta hosts inside WhatsApp, and it is not a ready-made bot you add from a directory. You host the process, set up a Meta app, and bind a Flatkey key. You do not have to write Cloud API code. Mochi uses that official API for you.

## Why the official Cloud API matters

Because WhatsApp uses the official Cloud API, no phone or WhatsApp app has to stay connected, and Mochi's channels guide says there is no ban risk from automation. Some unofficial WhatsApp bots connect by scanning a QR code with the WhatsApp app on a phone. That is a different approach, and it is not how Mochi connects.

The trade-off is setup. You need a Meta developer account and a number registered to the Cloud API.

## What you need before you connect WhatsApp

WhatsApp needs a public HTTPS address, because Meta sends messages to a webhook on your server. [Railway]({{railway}}) is one click and gives you an HTTPS address.

You need:

1. **Mochi running on a host with public HTTPS.** The [setup guide]({{guide}}) and [tutorial video]({{tutorial}}) cover the install path. For a bot that should stay up all day, [deploy it on a server]({{deploy}}).
2. **A Flatkey key.** Open **Flatkey API key** in the dashboard, create a key on [Flatkey]({{flatkey}}), paste it and bind it. New Flatkey accounts get $1 in free credit. Mochi does not take your own OpenAI key.
3. **A Meta app with the WhatsApp product,** linked to a Meta business portfolio, and a phone number registered to the Cloud API. That number can't also be on the WhatsApp or WhatsApp Business app.
4. **Four values from Meta:** a permanent access token from a system user (with the `whatsapp_business_messaging` and `whatsapp_business_management` permissions), the phone number ID, the app secret, and a verify token you make up.

In the dashboard, open **Channels** and pick WhatsApp. If a label in Meta's dashboard changes, trust the Channels page and [Meta's WhatsApp Cloud API docs](https://developers.facebook.com/docs/whatsapp/cloud-api) over a blog post.

## How to set up a WhatsApp AI chatbot

1. Deploy Mochi on a host with public HTTPS, then bind your [Flatkey]({{flatkey}}) key.
2. Create or open a bot and set its persona, or start from the companion or Q&A / support preset.
3. Open **Channels**, choose WhatsApp, and connect it with the permanent access token, phone number ID, app secret and your verify token.
4. In the Meta app, open **WhatsApp**, then **Configuration**, and set the webhook to `https://<your-mochi>/webhook/whatsapp/<botId>` with the same verify token. Subscribe to `messages`.
5. Send the number a WhatsApp message from your own phone and check the reply. Optional: add documents in **Knowledge base**.

Mochi answers Meta's webhook check, checks the signature on every delivery with the app secret, answers Meta right away and writes the reply in the background. If Meta delivers the same message twice, Mochi handles it once.

## What works on WhatsApp, and what does not

| | On WhatsApp with Mochi |
|---|---|
| Text | Both ways. Long replies are split at 4096 characters. |
| Pictures | Incoming pictures and their captions go to the vision model. Reply pictures are uploaded to Meta and sent by id. |
| Videos | Watched when the bot answers. A short clip goes whole to a video model, picture and sound; a longer clip is read from a few stills plus a transcript of its sound. See [video understanding AI](/blog/video-understanding-ai). |
| Voice messages, stickers, files, locations | Arrive as text notes. Mochi has no speech-to-text, so it cannot listen to a voice message. |
| Voice replies | Sent as an mp3 audio message after the text, if you turn voice replies on. |
| Read receipts and typing | The message gets blue ticks and "typing..." while the model thinks. |
| Groups | Only groups made through Meta's Groups API, where the business number creates the group and people join by invite link. |
| History | None. The Cloud API has no history endpoint, so Mochi only has messages the bot received. |

In a group, the sender is the participant, and the bot treats replies to it and @-mentions of its number as addressed to it.

Customers often send a short video instead of describing a problem, such as a product that arrived damaged or an error on a screen. On WhatsApp, Mochi can [watch videos people send](/blog/video-understanding-ai) before it replies.

The clip is only downloaded when the bot decides to answer, and only one clip is read per answer. A clip up to 60 seconds by default goes whole to the video model (gemini-3.5-flash on Flatkey by default), which watches the picture, listens to the sound and describes what happens. A longer clip, or one the video model refuses, is read from up to 6 stills plus a transcript of its sound, and only the first 300 seconds by default. A clip over 20 MB by default is not downloaded, and the bot asks for a shorter clip or a screenshot if it matters. These limits are set per bot under **Models & abilities**, then **Videos**. If you run Mochi without Docker, longer clips need ffmpeg.

## The 24-hour rule and scheduled messages

WhatsApp only allows free-form messages to someone who wrote to the number in the last 24 hours. Replies are always inside that window. A [scheduled message](/blog/discord-reminder-bot) to a quiet chat is refused by WhatsApp with error 131047, which Mochi explains in the log. If you plan reminders on WhatsApp, keep that limit in mind.

## Memory, knowledge and what you pay

Mochi remembers people and conversations, per person and per room. In the **Memory** tab you can inspect what was written down, forget a person or a room, and download a backup, as the [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains. Knowledge files are optional; turn on **Only answer from the knowledge base** if the bot should stay inside your documents. Under **Models & abilities** you can set a **daily token budget**. Once it is reached, the bot goes quiet until the next UTC day.

Mochi itself is free under the MIT license. What costs money is the model that writes replies, and the host if you use one. The models come from [Flatkey]({{flatkey}}), priced at least 20% below the model makers' official prices, with one key and one bill. Failed calls cost $0. WhatsApp itself can add its own charges, which are not Flatkey charges. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post explains the Mochi and Flatkey bills in more detail. This is not an offline, on-device model. Memory stays on your server, but Mochi still sends the conversation to the model through Flatkey to write a reply.

## How this differs from a hosted WhatsApp bot platform

Hosted WhatsApp bot platforms are often easier to start: you sign up, connect a number, and the vendor keeps the process running, usually for a monthly plan. Mochi asks you to host a process and to set up your own Meta app. That takes more time. In return you can run more than one bot on the same install, each with its own persona, knowledge, channels, memory, models and daily budget. The same bot can also talk in Discord, Telegram, Slack, QQ, LINE or a website widget. The code is MIT-licensed on [GitHub]({{github}}).

## FAQ

**Do I need to know how to code?**
No. You deploy Mochi, bind a Flatkey key, and follow the WhatsApp guide in **Channels** and in the Meta app.

**Can I use the number that is on my WhatsApp app?**
No. The number registered to the Cloud API can't also be on the WhatsApp or WhatsApp Business app. Use a separate number.

**Can the bot understand voice messages?**
No. Mochi has no speech-to-text, so voice messages arrive as text notes. It can send voice replies as mp3 audio if you turn voice replies on.

**Can the bot watch a video someone sends on WhatsApp?**
Yes. A video sent on WhatsApp is watched when the bot answers: a short clip whole, with its sound, and a longer clip from stills and a transcript. Video reading can be turned off per bot, and with no video model set the bot reads stills only.

**Can the bot message someone first?**
Only within WhatsApp's rules. Free-form messages only reach someone who wrote in the last 24 hours, so a scheduled message to a quiet chat is refused.

**Is the conversation private?**
Memory stays on your server. Messages pass through Meta's WhatsApp platform, and replies go through Flatkey, so the model provider sees the messages it answers.

A WhatsApp AI chatbot is worth hosting yourself when your customers or community already talk on WhatsApp, and you want the memory, the persona and the model choice under your control. Set it up, send a test message, and check the memory and the answers before you share the number widely.
