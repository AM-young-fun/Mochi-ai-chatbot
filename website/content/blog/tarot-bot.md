---
title: "Tarot Bot You Can Host Yourself in Telegram and Discord"
description: "A tarot bot draws a card and reads it in chat. Here is how tarot readings work in Mochi, where they run, what they cost, and what they do not claim."
published: "2026-12-11"
updated: "2026-12-11"
keywords: ["tarot bot","ai tarot","telegram tarot bot","discord tarot bot","tarot reading bot"]
---

A tarot bot draws a tarot card when you ask and gives you a reading in the same chat. Some are hosted bots you add from a directory. You can also host one yourself, as part of an AI chatbot you run on your own computer or a server.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you host yourself. It can live in [Telegram](/blog/telegram-ai-chatbot), [Discord](/blog/discord-ai-chatbot), [Slack](/blog/ai-chatbot-for-slack), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot) or a [website chatbot widget](/blog/chatbot-widget), and it has a tarot feature you can switch on per bot. Model replies come from [Flatkey]({{flatkey}}), Mochi's only model provider. The software has no subscription fee. You pay for model usage, and for hosting if you want the bot online all day.

## What a tarot bot does in Mochi

You ask in plain words. "Mochi, pull a card for me", "What's my card today?" or "Should I take the new job?" all work. There are no commands to learn.

Mochi then draws a random card from the full 78-card deck, the Major Arcana and all four suits. About one in three draws comes up reversed. It sends the card's picture first, then the reading under it, as a reply to the message that asked.

The reading names the card, says whether it is upright or reversed, and ties its meaning to your day or your question. Each reading ends with one small step you can take in the next few hours and a one-line affirmation. A reversed card is read as something to notice and adjust, not as bad news.

The card pictures ship with Mochi, drawn in Mochi's style with Mochi as the figure on the card, plus a reversed version of every card. No image is generated while you chat. The [tarot readings page](/tarot) shows the deck and a real draw in Telegram.

## One card every 3 hours

Each person gets one card every 3 hours. If you ask again sooner, Mochi shows the card you already have and looks at it from another angle, instead of drawing a new one. That way nobody keeps asking until a better card comes up.

In a Discord server or a Telegram group, anyone can ask for their own card, and each person keeps their own draw for those 3 hours. You can also ask for a card for a friend in the chat, and Mochi reads it for them by name.

## How to set up a tarot bot

Tarot is off until you switch it on, one bot at a time.

1. Run Mochi on your computer with the [setup guide]({{guide}}), or [deploy it on a server]({{deploy}}) if the bot should stay online. [Railway]({{railway}}) is one click. The [tutorial video]({{tutorial}}) walks through the same install.
2. Open **Flatkey API key** in the dashboard, create a key on [Flatkey]({{flatkey}}), paste it and bind it. New Flatkey accounts get $1 of free credit. Mochi does not take an existing OpenAI key.
3. Connect a chat app in **Channels**: Telegram, Discord, Slack, QQ, LINE or the website widget. Each channel post linked above covers its own setup.
4. In the dashboard, open the bot's settings and turn on **Tarot**.
5. Ask Mochi for a card in the chat and check the picture and the reading.

On LINE, pictures need your server's public address (`PUBLIC_URL`). If the bot should answer from documents as well, the [knowledge base chatbot](/blog/knowledge-base-chatbot) post covers that part. If a label in the dashboard changes, trust the dashboard over a blog post.

## What a tarot reading costs

Mochi itself is free under the MIT license. A reading uses one normal chat reply from the model provider, the same as any other message, because the card pictures are included. Model usage is billed on [Flatkey]({{flatkey}}), where official models are priced at least 20% below the model makers' official prices, with one key and one bill. Failed calls cost $0. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post explains the bills and how a daily token budget caps a busy day.

This is not an offline, on-device model. Memory and settings stay on your server, and you can inspect or forget them, as the [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains. To write a reply, including a reading, Mochi still sends the conversation to the model through Flatkey.

## What a tarot bot is not

Mochi draws a random card and gives a reading based on the card's traditional meaning and your question. Treat it like any tarot reading: a prompt for reflection and a bit of fun, not a prediction.

The readings are kept warm, even for cards like Death or The Tower, which are read as change rather than disaster. Mochi will not predict illness, money amounts, legal results or someone else's feelings, and it will not tell anyone to make a big decision because of a card.

A tarot bot is not a separate product here. It is one switch on a chatbot that also remembers people, answers from documents you upload, reads images and can search the web. If you only want a quick tarot reading on a website, a hosted tarot site may be simpler than hosting a bot.

## FAQ

**Does a tarot reading cost extra in Mochi?**
No. The card pictures are included, so a reading uses one normal chat reply from your model provider, the same as any other message.

**Which apps can the tarot bot read cards in?**
Telegram, Discord, Slack, QQ, LINE and the chat widget on your own website. The card's picture is sent along with the reading in each of them. On LINE, pictures need your server's public address.

**Why do I get the same card when I ask again?**
Each person gets one card every 3 hours. Asking sooner shows the card you already have, and Mochi goes deeper on it instead of drawing a new one.

**Can I turn tarot off?**
Yes. Tarot is off by default and is a single switch in each bot's settings in the dashboard.

**Is the reading a prediction?**
No. It is a random card read against your question, meant for reflection and fun. Mochi will not predict illness, money amounts, legal results or someone else's feelings.

A tarot bot is easy to add when you already run a chatbot in the chats you use. Set up Mochi, connect a chat app, switch on Tarot, and ask for a card. Read it as a prompt to think, not as an answer about the future.
