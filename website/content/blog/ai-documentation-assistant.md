---
title: "AI Documentation Assistant You Host Yourself"
description: "An AI documentation assistant answers from your product docs. Here is how to set one up with Mochi, what it costs, and what it does not do."
published: "2026-12-03"
updated: "2026-12-17"
keywords: ["ai documentation assistant","documentation assistant","ai chatbot for documentation","documentation chatbot","technical documentation chatbot"]
---

An AI documentation assistant answers questions from your product docs, API references, and help articles, instead of making people hunt through a sidebar. Many options are hosted assistants that live on a documentation platform you already pay for. You can also host one yourself.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you run on your own computer or a server. You upload the docs, then put the same bot in a [website chatbot widget](/blog/chatbot-widget) on your site, or in [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [Slack](/blog/ai-chatbot-for-slack), [QQ](/blog/qq-ai-chatbot), or [LINE](/blog/line-ai-chatbot). It answers from a [knowledge base](/blog/knowledge-base-chatbot) you upload. Model replies come from [Flatkey]({{flatkey}}), Mochi's only model provider. The software has no subscription fee. You pay for model usage, and for hosting if you want the bot online all day.

## What an AI documentation assistant should do

The useful version answers from documentation you already publish. A reader asks how a feature works, or how to call an API, and the bot should pull the matching passages and reply from those, instead of inventing a step that was never written down.

That is a narrower job than a lot of "documentation AI" pages describe. Some of those tools write or rewrite the docs themselves. Mochi does not write your documentation for you. It answers from files and public pages you give it.

It is also a different job from an [internal chatbot](/blog/internal-chatbot) for company policies in a staff Slack room. An AI documentation assistant is usually for customers or developers who are already on your docs site, or in a public community.

If you need a person taking over the chat, a ticket queue, or an assistant that is built into a documentation platform as a plugin, a hosted docs tool is a better match than this setup. Mochi is a chatbot you host, with a knowledge base, not a documentation platform.

## What Mochi can do with your docs

Start with the docs people already try to search: Markdown, PDF, Word, or a public web page. In **Knowledge base** you upload those sources. Retrieval runs on your server. A private or login-only URL will not be fetched, so a docs site behind a login needs to be exported and uploaded as files. If the bot should stay inside those documents and not guess, turn on **Only answer from the knowledge base**. The [knowledge base chatbot](/blog/knowledge-base-chatbot) post covers how to check answers in **Test retrieval** and **Playground**.

Replies are not guaranteed to cite a filename in the chat. What you can inspect is retrieval. If you need every answer to show a source link the way some hosted docs assistants do, do not treat Mochi as a drop-in replacement for that feature.

The same bot can talk where readers already ask:

- A [website chatbot widget](/blog/chatbot-widget) on your documentation site, limited to your domains under **Allowed sites**.
- [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [Slack](/blog/ai-chatbot-for-slack), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot), or [WhatsApp](/blog/whatsapp-ai-chatbot) (through Meta's official Cloud API), if that is where the community asks product questions. [LINE](/blog/line-ai-chatbot) and [WhatsApp](/blog/whatsapp-ai-chatbot) both need a public HTTPS webhook, because those platforms deliver messages to your server.

In **Persona**, set the name, greeting, tone and rules, and pick the Q&A / support preset when the job is answering from documents. The dashboard is available in English, Chinese, Japanese and Portuguese. You can run more than one bot on the same install, each with its own persona, knowledge, channels, memory, models and daily budget, which helps when a public docs bot should not share an internal handbook.

Image reading and web search are optional. Under **Models & abilities** you can turn either off if the bot should stay closer to your documents. Mochi also remembers people and rooms; the [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains how to inspect, forget, or back up that store. Channel tokens and the Flatkey key are not included in a bot backup.

## What you actually pay

There is no Mochi subscription. You pay for model usage through [Flatkey]({{flatkey}}): official models are priced at least 20% below official prices, you use one key and one bill, and new accounts get $1 of free credit. That is the only offer to mention here. Mochi does not take an OpenAI key you already have.

Retrieval itself does not add a separate search bill. Matching passages then go into the prompt, so the amount of retrieved text affects model usage. Under **Models & abilities** you can set a **daily token budget** per bot. Once the budget is reached, the bot goes quiet until the next UTC day. **Usage & cost** shows tokens per day by bot, ability and model. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post explains those bills in more detail.

On your own computer, the bot is online while the computer is on. For a bot that should stay up all day, put it on a server. [Deploy on Railway]({{railway}}) is one click; Railway bills its own usage to you. Other options are on the [deploy page]({{deploy}}).

This is not an offline, on-device model. Knowledge and memory stay on your server. To write a reply, Mochi still sends the conversation, including the matching passages, to the model through Flatkey.

## What to be careful about with published docs

Documents go stale when the product changes. Importing a public web page is a snapshot of that page at the time you add it, not a live crawl. When a guide changes, add the new version and remove the outdated one from **Knowledge base**.

Because replies go through Flatkey, an AI documentation assistant is not the same thing as keeping every file entirely inside your network. Public product docs are often fine to send as retrieved passages. If a draft, unreleased API, or partner-only page should never leave your servers, do not put it in a bot that has to send retrieved text to a model provider.

Also connect the bot only to the website domains and community channels where those docs are allowed to be discussed. Mochi does not describe a way to enforce different document permissions for different people in the same bot.

## How to set up an AI documentation assistant

The [setup guide]({{guide}}) and the [tutorial video]({{tutorial}}) walk through the install:

1. Install Mochi with the one-line installer on your computer, or deploy it on a server. The first time you open the dashboard, you choose an admin password.
2. Open **Flatkey API key**, create a key on [Flatkey]({{flatkey}}), paste it and click **Bind key**. Mochi verifies the key and stores it only on your server.
3. Click **New bot** and pick **Q&A / support bot**, or switch the first bot's type. In **Persona**, set the name, greeting, tone and any rules, such as when to say it does not know.
4. Open **Knowledge base** and add the documentation people should be able to ask about. Use **Test retrieval**, then **Playground**, with questions readers actually ask, including questions the docs do not cover.
5. Turn on **Only answer from the knowledge base** if the bot should stay inside your documents. Then connect a [website chatbot widget](/blog/chatbot-widget) under **Allowed sites**, or another channel in **Channels**.

## FAQ

**Is this a plugin for my documentation platform?**
No. An AI documentation assistant in Mochi is a bot you host. It is not a built-in assistant for a docs-site platform, and it does not write or rewrite your documentation for you.

**Will every answer include a source link?**
No. Replies are not guaranteed to cite a filename in the chat. You can inspect what was retrieved, then fix the documents or the question if the match is weak.

**Can it read a private docs site automatically?**
No. A page import has to be a public URL. For docs behind a login, export the pages and upload them as files.

**Do replies stay entirely on my server?**
No. Knowledge and memory stay on your server, but Mochi sends the conversation, including matching passages, to Flatkey to get a reply.

**What do I pay for?**
The software is free under the MIT license. You pay for model usage on Flatkey, and for hosting if you use a server. New Flatkey accounts get $1 in free credit. You can cap usage with a daily token budget.

An AI documentation assistant is worth hosting yourself when you already have docs you trust, and you want readers to ask them on your site or in a community you run. Set it up, keep the docs current, and check the answers before you let it speak for your product.
