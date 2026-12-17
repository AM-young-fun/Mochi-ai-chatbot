---
title: "Internal Chatbot You Host for Your Team's Docs"
description: "An internal chatbot answers your team's questions from your own documents. Here is how to set one up with Mochi, what it costs, and what it does not do."
published: "2026-12-02"
updated: "2026-12-17"
keywords: ["internal chatbot","internal knowledge chatbot","employee chatbot","chatbot for internal documents"]
---

An internal chatbot is a bot your team can ask about company documents: policies, onboarding notes, product facts, or the same questions that already land in Slack. Many options are hosted helpdesks or employee-assistant plans. You can also host one yourself.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you run on your own computer or a server. You set it up from a web dashboard and can put the same bot in [Slack](/blog/ai-chatbot-for-slack), [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot), or a [website chatbot widget](/blog/chatbot-widget). It answers from a [knowledge base](/blog/knowledge-base-chatbot) you upload, and can keep a [memory](/blog/ai-chatbot-with-memory) you can inspect. Model replies come from [Flatkey]({{flatkey}}), Mochi's only model provider. The software has no subscription fee. You pay for model usage, and for hosting if you want the bot online all day.

## What an internal chatbot should do

The useful version answers from documents your team already trusts. Someone asks how a policy works, or what the current process is, and the bot should pull the matching passages and reply from those, instead of inventing a rule it never saw.

That is a narrower job than a lot of "internal chatbot" pages describe. Those write-ups often add leave requests, IT tickets, or document permissions that hide a file from one group and show it to another. Mochi does not describe those workflows, and it does not document per-document access control at retrieval time. If a page should not be visible to everyone who can talk to the bot, do not put it in that bot's knowledge base.

If you need a shared ticket queue, a person taking over the chat, or Microsoft Teams in the same product, a hosted internal tool is a better match than this setup. Mochi is a chatbot you host, with a knowledge base, not an HR or IT helpdesk.

## What Mochi can do for an internal chatbot

Start with the questions your team already asks. Put the answers in files the bot can read: PDF, Word, Markdown, or a public web page. In **Knowledge base** you upload those sources. Retrieval runs on your server. A private or internal URL will not be fetched, so an intranet wiki usually needs to be exported and uploaded as files. If the bot should stay inside those documents and not guess, turn on **Only answer from the knowledge base**. The [knowledge base chatbot](/blog/knowledge-base-chatbot) post covers how to check answers in **Test retrieval** and **Playground**.

The same bot can talk where the team already is:

- [Slack](/blog/ai-chatbot-for-slack), if that is your workplace chat. Slack uses Socket Mode, so a public URL is not required.
- [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot), or [WhatsApp](/blog/whatsapp-ai-chatbot) (through Meta's official Cloud API), if those are the rooms that matter. [LINE](/blog/line-ai-chatbot) and [WhatsApp](/blog/whatsapp-ai-chatbot) both need a public HTTPS webhook, because those platforms deliver messages to your server.
- A [website chatbot widget](/blog/chatbot-widget), limited to your domains under **Allowed sites**, if you want it on an internal site you control.

In **Persona**, set the name, greeting, tone and rules, and pick the Q&A / support preset when the job is answering from documents. The dashboard itself is available in English, Chinese, Japanese and Portuguese. You can run more than one bot on the same install, each with its own persona, knowledge, channels, memory, models and daily budget, which helps when one team should not share another team's documents.

Image reading and web search are optional. Under **Models & abilities** you can turn either off if the bot should stay closer to your documents. Mochi also remembers people and rooms; the [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains how to inspect, forget, or back up that store. Channel tokens and the Flatkey key are not included in a bot backup.

## What you actually pay

There is no Mochi subscription. You pay for model usage through [Flatkey]({{flatkey}}): official models are priced at least 20% below official prices, you use one key and one bill, and new accounts get $1 of free credit. That is the only offer to mention here. Mochi does not take an OpenAI key you already have.

Retrieval itself does not add a separate search bill. Matching passages then go into the prompt, so the amount of retrieved text affects model usage. Under **Models & abilities** you can set a **daily token budget** per bot. Once the budget is reached, the bot goes quiet until the next UTC day. **Usage & cost** shows tokens per day by bot, ability and model. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post explains those bills in more detail.

On your own computer, the bot is online while the computer is on. For a bot that should stay up all day, put it on a server. [Deploy on Railway]({{railway}}) is one click; Railway bills its own usage to you. Other options are on the [deploy page]({{deploy}}).

This is not an offline, on-device model. Knowledge and memory stay on your server. To write a reply, Mochi still sends the conversation, including the matching passages, to the model through Flatkey.

## What to be careful about with company documents

Because replies go through Flatkey, an internal chatbot is not the same thing as keeping every document entirely inside your network. If a policy, salary table, or unreleased plan should never leave your servers, do not put it in a bot that has to send retrieved text to a model provider.

Also connect the bot only to the Slack workspace, Discord server, or other channels where those documents are allowed to be discussed. Mochi does not describe a way to enforce different document permissions for different people in the same bot.

Documents go stale when the real policy changes. Importing a public web page is a snapshot of that page at the time you add it, not a live crawl of your intranet. When something changes, add the new version and remove the outdated one from **Knowledge base**.

## How to set up an internal chatbot

The [setup guide]({{guide}}) and the [tutorial video]({{tutorial}}) walk through the install:

1. Install Mochi with the one-line installer on your computer, or deploy it on a server. The first time you open the dashboard, you choose an admin password.
2. Open **Flatkey API key**, create a key on [Flatkey]({{flatkey}}), paste it and click **Bind key**. Mochi verifies the key and stores it only on your server.
3. Click **New bot** and pick **Q&A / support bot**, or switch the first bot's type. In **Persona**, set the name, greeting, tone and any rules, such as when to say it does not know.
4. Open **Knowledge base** and add the documents the team should be able to ask about. Use **Test retrieval**, then **Playground**, with questions people actually ask, including questions the docs do not cover.
5. Connect a channel in **Channels**. For Slack, follow the [Slack](/blog/ai-chatbot-for-slack) post. Turn on **Only answer from the knowledge base** if the bot should stay inside your documents.

## FAQ

**Is this an employee helpdesk?**
No. An internal chatbot in Mochi can answer from documents you upload. It does not describe leave requests, IT tickets, a shared inbox, or a person taking over the chat.

**Can it read our private wiki automatically?**
No. A page import has to be a public URL. For an intranet or private wiki, export the pages and upload them as files.

**Do replies stay entirely on our server?**
No. Knowledge and memory stay on your server, but Mochi sends the conversation, including matching passages, to Flatkey to get a reply.

**Can I use Microsoft Teams?**
No. Mochi can live in Slack, Discord, Telegram, QQ, LINE, WhatsApp, and a website widget. It does not cover Microsoft Teams.

**What do we pay for?**
The software is free under the MIT license. You pay for model usage on Flatkey, and for hosting if you use a server. New Flatkey accounts get $1 in free credit. You can cap usage with a daily token budget.

An internal chatbot is worth running when your team already has documents it trusts, and you want to ask those documents in the same chat you already use. Host it yourself, keep the docs current, and be honest about what still goes to the model provider.
