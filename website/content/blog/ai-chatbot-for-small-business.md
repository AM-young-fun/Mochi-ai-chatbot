---
title: "AI Chatbot for Small Business You Host Yourself"
description: "An AI chatbot for small business can run on your own server. Here is what Mochi answers from your docs, where it can talk, and what you actually pay."
published: "2026-12-01"
updated: "2026-12-16"
keywords: ["ai chatbot for small business","small business chatbot","ai chatbot for business"]
---

An AI chatbot for small business is a bot that can answer the questions you already field every day: your hours, your prices, what you offer, and how to get in touch. Many options are hosted services you install on a website and pay a monthly plan for. You can also host one yourself.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you run on your own computer or a server. You set it up from a web dashboard and can put the same bot on a [website chatbot widget](/blog/chatbot-widget), and in [Slack](/blog/ai-chatbot-for-slack), [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot) or [WhatsApp](/blog/whatsapp-ai-chatbot). It can answer from a [knowledge base](/blog/knowledge-base-chatbot) you upload, and keep a [memory](/blog/ai-chatbot-with-memory) you can inspect. Model replies come from [Flatkey]({{flatkey}}), Mochi's only model provider. The software has no subscription fee. You pay for model usage, and for hosting if you want the bot online all day. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post explains what those bills are and how to cap them.

## What an AI chatbot for small business usually is

If you search for an AI chatbot for small business, you will mostly find hosted website bots. Those pages often sell a monthly plan, a widget you paste into a site, and extras such as lead forms, a person taking over the chat, or a booking link. That can be the right product if you want someone else to run the software and you need those extras in the same tool.

Mochi is a different path. You host the process, you upload the documents the bot should use, and you choose the channels. It is built as a chatbot you control, not as a helpdesk inbox or a booking desk. If you need appointment booking, a shared team inbox, or a phone line in the same product, a hosted support tool is a better match than this setup.

A small business chatbot in Mochi can still do the core job those searches point to: answer from your own facts, on your website and in the chats your team or customers already use, without a Mochi subscription.

## What Mochi can do for a small business

Start with the questions you actually get. Put the answers in files the bot can read: PDF, Word, Markdown, or a public web page. In **Knowledge base** you upload those sources. Retrieval runs on your server. If the bot should stay inside those documents and not guess, turn on **Only answer from the knowledge base**. The [knowledge base chatbot](/blog/knowledge-base-chatbot) post covers how to check the answers in **Test retrieval** and **Playground**.

The same bot can talk where people already are:

- A [website chatbot widget](/blog/chatbot-widget) on a site you control. The widget can show an animated LivLiv character (Mochi by default).
- [Slack](/blog/ai-chatbot-for-slack), if your team already works there.
- [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot) or [WhatsApp](/blog/whatsapp-ai-chatbot), if those are the rooms that matter. [LINE](/blog/line-ai-chatbot) and [WhatsApp](/blog/whatsapp-ai-chatbot) both need a public HTTPS webhook, because those platforms deliver messages to your server.

In **Persona**, set the name, greeting, tone and rules, and pick the Q&A / support preset when the job is answering from documents. The dashboard itself is available in English, Chinese, Japanese and Portuguese.

Mochi also remembers people and conversations, per person and per room. In the **Memory** tab you can see what was written down, forget a person or a room, and download or import a backup. Channel tokens and the Flatkey key are not included in that backup. The [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains how that store works. You can run more than one bot on the same install, each with its own persona, knowledge, channels, memory, models and daily budget.

Image reading and web search are optional. Under **Models & abilities** you can turn either off if you want the bot to stay closer to your documents. If customers send short clips, such as a product that arrived damaged, Mochi can also watch [videos people send](/blog/video-understanding-ai) on its chat channels before it replies.

This is more setup than signing up for a hosted widget. You install Mochi, bind a Flatkey key, and keep a process running. The [setup guide]({{guide}}) covers a one-line install on your computer. The [tutorial video]({{tutorial}}) walks through the same path.

## What you actually pay

Mochi itself is free under the MIT license. What costs money is the model that writes replies. Those models come from [Flatkey]({{flatkey}}), priced at least 20% below the model makers' official prices, with one key and one bill. Failed calls cost $0. New Flatkey accounts get $1 in free credit. Mochi does not take an OpenAI key you already have. Check current model prices on Flatkey before you choose a model.

If you run Mochi on your own computer, there is no hosting bill, but the bot is only online while that computer is on. For a website widget or a busy Slack workspace that should answer all day, [deploy it on a server]({{deploy}}). [Railway]({{railway}}) is one click. The host sets that price, not Mochi.

Some chat platforms also have their own quotas. The [LINE AI chatbot](/blog/line-ai-chatbot) post covers Official Account limits. Those are not Flatkey charges.

Under **Models & abilities** you can set a **daily token budget**. Once the budget is reached, the bot goes quiet until the next UTC day. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post breaks down what uses tokens and how to cap a busy day. There is no typical monthly total to quote here, because it depends on the model, the reply length, how busy the rooms are, and which abilities you leave on.

This is not an offline, on-device model. Memory, knowledge and settings stay on your server. To write a reply, Mochi still sends the conversation to the model through Flatkey.

## What this setup does not include

The documented product is the bot, the dashboard, the knowledge base, the memory, and the channels listed above. This post does not describe appointment booking, payment collection, a CRM connection, a ticket queue, or a live person taking over the chat inside Mochi. It can talk on [WhatsApp](/blog/whatsapp-ai-chatbot) through Meta's official Cloud API, but WhatsApp only allows free-form messages to someone who wrote to the number in the last 24 hours, so it is not a tool for outbound campaigns. It does not cover phone, Instagram, Messenger or Microsoft Teams. If those are required on day one, use a tool that ships them.

You also create your own connections: a widget snippet on your site, or app tokens for Slack and the other channels. That takes more time than approving a hosted app. The tradeoff is that you can read the [code]({{github}}), keep the data on your server, and decide which model writes the replies.

## How to set up an AI chatbot for small business

1. Install Mochi on your computer, or deploy it on a server. The first time you open the dashboard, choose an admin password.
2. Bind your [Flatkey]({{flatkey}}) key.
3. Click **New bot** or use the first bot. In **Persona**, set the name, greeting, tone and rules, and pick the Q&A / support preset.
4. Add your hours, prices, policies or help docs in **Knowledge base**. If the bot should stay inside those files, turn on **Only answer from the knowledge base**. Check questions in **Test retrieval** and **Playground**.
5. Open **Channels**. Add a [website chatbot widget](/blog/chatbot-widget) if visitors come to your site, and add [Slack](/blog/ai-chatbot-for-slack), [WhatsApp](/blog/whatsapp-ai-chatbot) or another channel if your team or customers already talk there.
6. Set a **daily token budget**, then send a few real questions and read the answers before you leave the bot on a public page or in a busy room.

If a label in a chat platform's settings changes, trust the Channels page in the dashboard over a blog post.

## FAQ

**Do I need to know how to code?**
No. You install Mochi, bind a Flatkey key, add your documents, and follow the channel guides in the dashboard.

**Does an AI chatbot for small business have to be a monthly plan?**
Not with Mochi. There is no Mochi subscription. You pay for model usage on Flatkey, for hosting if the bot should stay online, and for any quota the chat platform itself counts.

**Can it live on my website and in Slack at the same time?**
Yes. The same bot can use the website widget and Slack, and can also join Discord, Telegram, QQ, LINE or WhatsApp. Connect each channel in **Channels**.

**Can it answer customers on WhatsApp?**
Yes. Mochi connects to WhatsApp through Meta's official Cloud API, and the [WhatsApp AI chatbot](/blog/whatsapp-ai-chatbot) post walks through the setup. WhatsApp needs a public HTTPS address, and free-form replies only reach someone who wrote to the number in the last 24 hours.

**Will it run if my computer is off?**
Not if Mochi is only running on that computer. Put it on a server if the bot should stay online all day. The [deploy page]({{deploy}}) lists the options.

**Is the conversation private?**
Memory, knowledge and settings stay on your server. Replies still go through Flatkey, so the model provider sees the messages it answers.

An AI chatbot for small business is worth hosting yourself when you want the answers to come from your own documents, the bot to live on a site and in chats you already use, and the bill to follow usage instead of a Mochi plan. Set it up, test the answers, and only then put it in front of customers.
