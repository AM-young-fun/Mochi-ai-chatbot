---
title: "AI Chatbot Pricing When You Host the Bot Yourself"
description: "AI chatbot pricing is often a monthly plan. Here is what you actually pay with Mochi: model usage, optional hosting, and how to cap the bill."
published: "2026-11-30"
updated: "2026-12-14"
keywords: ["ai chatbot pricing","ai chatbot cost","how much does an ai chatbot cost","chatbot pricing"]
---

AI chatbot pricing is usually sold as a monthly plan: a pool of messages or credits, sometimes a fee per conversation or per support seat. That can be the right fit if you want a hosted bot with no server to run. You can also host the software yourself and pay for the model usage behind each reply.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you run on your own computer or a server. The software has no subscription fee. Model replies come from [Flatkey]({{flatkey}}), Mochi's only model provider. You pay for those model calls, for hosting if you want the bot online all day, and for any message quota the chat platform itself counts. Here is what that kind of AI chatbot pricing includes, what adds to the bill, and how to cap it.

## What AI chatbot pricing usually means

Most comparison pages group hosted chatbot bills into a few patterns:

- A monthly plan that includes a set number of messages, credits or conversations, then a higher plan or overages when you go past that.
- A charge each time the bot starts a conversation, or each time it is treated as having resolved one.
- A fee per human teammate, sometimes with AI usage billed on top.

Those products are often website or helpdesk bots. Mochi is a bot you host, then connect to Discord, Telegram, Slack, QQ, LINE, WhatsApp or a [website chatbot widget](/blog/chatbot-widget). It does not sell a Mochi monthly plan, message credits, or seats. It also does not replace a team inbox or a per-resolution helpdesk agent. If that is the product you need, a hosted support tool is a better match than this setup.

## What you pay for with Mochi

Three bills can show up. Only the first one is required to try it.

1. **Model usage on Flatkey.** Every reply, and some optional extras, uses models through one [Flatkey]({{flatkey}}) key and one balance. Official models there are priced at least 20% below the model makers' official prices. Failed calls cost $0. New Flatkey accounts get $1 in free credit. Mochi does not take an OpenAI key you already have.
2. **Hosting, if the bot should stay up.** You can run Mochi on your own computer with the [setup guide]({{guide}}). In that case there is no hosting bill, but the bot is only online while the computer is on. For a bot that should stay in a busy Discord server or on a website all day, [deploy it on a server]({{deploy}}). [Railway]({{railway}}) is one click. The host sets that price, not Mochi, so check the host before you assume a number.
3. **The chat platform's own limits.** Some channels count messages against a plan you already have with that platform. The [LINE AI chatbot](/blog/line-ai-chatbot) post covers Official Account quotas. Discord, Telegram, Slack, QQ, WhatsApp and a website widget have their own rules too. Those are not Flatkey charges.

Mochi itself stays free under the MIT license, including when you run more than one bot. Each bot can have its own persona, knowledge, channels, memory, models and daily budget.

## What actually uses tokens

A chat reply is the main cost. Optional abilities add more calls. Under **Models & abilities** you can turn each one off if you do not need it.

| Ability | What it adds when it is on |
|---|---|
| Chat | The model that writes the reply, including the persona, recent messages, memory and any knowledge passages you give it |
| Memory | One memory-model call per room every N messages (the default is 12) |
| Web search | One search-model call per search (you can cap searches per reply) |
| Image reading | Image input tokens on the vision model, only for messages that include images |
| Knowledge base | No charge for retrieval. Matching passages add a few hundred prompt tokens to the chat call |

Knowledge lookup runs on your server with full-text search. It does not make a separate embedding API call. The details of what is stored, and how you inspect or forget it, are in the [AI chatbot with memory](/blog/ai-chatbot-with-memory) post. If the bot should stay inside your documents, the [knowledge base chatbot](/blog/knowledge-base-chatbot) post covers that path.

New bots start with a fast DeepSeek model for chat and memory, a GPT model for reading images, and a Claude model for web search. You can change any of those in the dashboard. Current model prices live on Flatkey, and they change, so check them there before you pick a model. There is no typical monthly total to quote here, because it depends on the model, reply length, how busy the rooms are, and which abilities you leave on.

## How to cap what a busy day can cost

For each bot, open **Models & abilities**:

- **Pick a model per job.** Keep a cheaper, faster model for everyday chat and memory, and a stronger one only for image reading or web search if you need it. You can also type a custom model ID from your Flatkey key.
- **Turn off what you do not use.** Memory, search and image reading each add calls. Changes apply straight away.
- **Set a daily token budget.** Once the bot hits it, it politely goes quiet until the next UTC day, and it makes no further model calls that day.
- **Tighten the limits.** Reply length, history length, how often memory updates, searches per reply and images per message all change how many tokens a busy room can burn.

**Usage & cost** shows tokens per day, broken down by bot, ability and model. You can add per-model prices there to see an estimated spend. That estimate is only as good as the prices you enter, and it is not a promise of a future bill.

If you run several bots on one install, a group companion and a document Q&A bot can have different models and different budgets. A spike in one room does not have to drain the other.

## How this differs from a hosted plan

A hosted chatbot plan is easier to start: you sign up, add a snippet or invite a shared app, and the vendor keeps it running. The bill is often predictable for a given plan, as long as you stay inside the included messages, credits or conversations. Going past that, or adding a channel or a teammate seat, can move you to a higher plan.

Mochi asks you to host a process and to bind a Flatkey key. In return you are not buying a Mochi message pack. You pay for the model work you use, you can change models without changing products, and you can stop a bot at a daily token ceiling. Memory and knowledge stay on your server. To write a reply, Mochi still sends the conversation to the model through Flatkey, so this is not an offline, on-device chatbot and it is not a way to hide messages from every provider.

If you mainly want a Character.AI style companion, the [self-hosted AI companion](/blog/own-your-ai-companion) post is the better starting point. If you want the same bot in a specific chat app, start from the [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [Slack](/blog/ai-chatbot-for-slack), [LINE](/blog/line-ai-chatbot), [QQ](/blog/qq-ai-chatbot) or [WhatsApp](/blog/whatsapp-ai-chatbot) setup posts, or the [website widget](/blog/chatbot-widget) post. LINE and WhatsApp both need a public HTTPS webhook, because those platforms deliver messages to your server. WhatsApp connects through Meta's official Cloud API.

## FAQ

**Is Mochi free?**
The software is free under the MIT license. You still pay for model usage on Flatkey, and for hosting if you use a server. New Flatkey accounts get $1 in free credit.

**How much does an AI chatbot cost per month with Mochi?**
There is no Mochi monthly plan to quote. Your bill is the Flatkey usage for the models you chose, plus hosting if the process stays online, plus any platform quotas. Check current model prices on Flatkey, then use **Usage & cost** and a daily token budget to see and cap what a real week looks like.

**Can I use an OpenAI key I already have?**
No. Mochi uses Flatkey only. Official models there are priced at least 20% below the model makers' official prices, with one key and one bill.

**Does a daily token budget stop all charges?**
It stops further model calls for that bot until the next UTC day. It does not cancel hosting from a cloud provider, and it does not change a chat platform's own message quota.

**Are my chats private because I host the bot?**
Memory and settings stay on your server. Replies still go through Flatkey, so the model provider sees the messages it answers.

AI chatbot pricing is easier to live with when you can see the tokens, change the model, and put a daily ceiling on a busy bot. Install Mochi, bind a Flatkey key, send a few test messages, and read **Usage & cost** before you let the bot loose in a large room.
