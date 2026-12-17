---
title: "Event Chatbot That Answers Attendees From Your Schedule"
description: "An event chatbot answers attendees from your schedule and event details. Here is how to set one up with Mochi, what it costs, and what it does not do."
published: "2026-12-09"
updated: "2026-12-17"
keywords: ["event chatbot","ai event chatbot","event chatbot for attendees","conference chatbot","attendee chatbot"]
---

An event chatbot answers attendee questions from the event information you already publish: the schedule, venue and parking notes, what to bring, and the rules for the day. People ask the same things late at night before doors open, and a small organizing team cannot answer every message. Many tools sold for this job also sell tickets or take payments. You can also host a narrower bot yourself, if the job is answering from event details you control.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you run on your own computer or a server. You set it up from a web dashboard and can put the same bot in a [website chatbot widget](/blog/chatbot-widget), [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [Slack](/blog/ai-chatbot-for-slack), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot) or [WhatsApp](/blog/whatsapp-ai-chatbot). It answers from a [knowledge base](/blog/knowledge-base-chatbot) you upload. Model replies come from [Flatkey]({{flatkey}}), Mochi's only model provider. The software has no subscription fee. You pay for model usage, and for hosting if you want the bot online all day.

## What an event chatbot should do

The useful version reads the event pages and files you give it, pulls the passages that match a question, and answers from those passages. If an attendee asks what time doors open, where to park, or whether bags are allowed, the reply should come from your published details, not from a schedule the model makes up.

That is a narrower job than a lot of event chatbot pages describe. Those write-ups often include ticket sales, registration forms, payments, or a handoff to a support agent. Mochi does not sell tickets, take payments, or describe a ticket queue or a person taking over the chat. It also does not guarantee that every reply names the page it used. What you can inspect is retrieval, in **Test retrieval**.

It is also a different job from an [AI chatbot for small business](/blog/ai-chatbot-for-small-business) that answers everyday questions about hours and prices, or an [SOP chatbot](/blog/sop-chatbot) for staff procedures. An event chatbot in this sense is for attendees who need the details of one event. If the details are missing or out of date, the bot should not guess. Tell attendees in the persona rules where to contact the organizers, and turn on **Only answer from the knowledge base** if the bot should stay inside those files.

## What you can put in the knowledge base

Start with the details attendees ask about most: the schedule, venue address, parking and transport notes, bag and camera rules, accessibility information, and the refund or transfer policy as you have written it. In **Knowledge base** you can add PDF, Word, Markdown and other files, or import a public web page. Retrieval runs on your server. A page import has to be a public URL. An event page that changes often is easier to keep current if you export it and upload the file again before the event.

Keep ticket order numbers, staff contact lists that should stay private, and access codes out of the files. Mochi does not document per-document access control at retrieval time. Anyone who can talk to a bot can ask about the files in that bot's knowledge base. If two events should not share information, run two bots. You can run more than one bot on the same install, each with its own persona, knowledge, channels, memory, models and daily budget.

## Where attendees can ask

The same event chatbot can live where attendees already look:

- A [website chatbot widget](/blog/chatbot-widget) on the event page, limited to your domains under **Allowed sites**.
- [Discord](/blog/discord-ai-chatbot) or [Telegram](/blog/telegram-ai-chatbot), if the event has a community server or group. In a Telegram group, turn Group Privacy off if the bot should remember the room, then remove the bot and add it again.
- [Slack](/blog/ai-chatbot-for-slack), if a volunteer or crew team uses it. Slack uses Socket Mode, so a public URL is not required.
- [QQ](/blog/qq-ai-chatbot) or [LINE](/blog/line-ai-chatbot), if those are the chats that matter.
- [WhatsApp](/blog/whatsapp-ai-chatbot), through Meta's official Cloud API, if attendees already message a WhatsApp number.

[LINE](/blog/line-ai-chatbot) and [WhatsApp](/blog/whatsapp-ai-chatbot) both need a public HTTPS webhook, because those platforms deliver messages to your server. WhatsApp only allows free-form messages to someone who wrote to the number in the last 24 hours, so it is not a tool for outbound campaigns. Mochi does not document SMS, Instagram, Messenger, or Microsoft Teams. If attendee support depends on those channels, this is not that product.

In **Persona**, set the name, greeting, tone and rules, and pick the Q&A / support preset when the job is answering from documents. The dashboard is available in English, Chinese, Japanese and Portuguese.

## How to set up an event chatbot

You need three things: Mochi running, a Flatkey key, and the event details you want the bot to use.

1. Install Mochi on your computer, or deploy it on a server. The [setup guide]({{guide}}) and the [tutorial video]({{tutorial}}) walk through the install. The first time you open the dashboard, you choose an admin password. For a bot that should stay up through the event, [deploy it on a server]({{deploy}}). [Railway]({{railway}}) is one click.
2. Open **Flatkey API key**, create a key on [Flatkey]({{flatkey}}), paste it and click **Bind key**. Mochi verifies the key and stores it only on your server. New Flatkey accounts get $1 of free credit. Mochi does not take an existing OpenAI key.
3. Click **New bot** and pick **Q&A / support bot**, or set the bot's type in **Persona**.
4. In **Knowledge base**, add the schedule and event files, or import a public event page. Check a handful of real attendee questions in **Test retrieval** and **Playground** before the bot is shared.
5. Turn on **Only answer from the knowledge base** if the bot should refuse questions that are not in those files.
6. Connect a channel, usually the website widget on the event page, and follow the in-dashboard guide.
7. Optional: under **Models & abilities**, turn off image reading or web search, and set a **daily token budget**. Once the budget is reached, the bot goes quiet until the next UTC day.

If a label in the dashboard changes, trust the dashboard and the [setup guide]({{guide}}) over a blog post.

## What you pay, and where the messages go

Mochi itself is free under the MIT license. What costs money is the model that writes replies. Those models come from [Flatkey]({{flatkey}}), priced at least 20% below the model makers' official prices, with one key and one bill. Failed calls cost $0. Check current model prices on Flatkey before you choose a model. A server, including [Railway]({{railway}}), is billed by the host. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post breaks down those bills and how to cap them.

This is not an offline, on-device model. Memory, knowledge files and settings stay on your server. To write a reply, Mochi still sends the conversation, including matching passages, to the model through Flatkey. Do not put attendee lists, order details, or files that must never leave your servers into this bot.

Mochi also remembers people and rooms. The [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains how to inspect, forget, or back up that memory. Channel tokens and the Flatkey key are not included in a backup.

## FAQ

**Can an event chatbot sell tickets or take payments?**
No. Mochi does not sell tickets, register attendees, or take payments. It answers questions from the event details you give it.

**Will every answer name the page it used?**
Not necessarily. You can inspect retrieval in **Test retrieval**, but replies are not guaranteed to cite a filename. If you need a citation in every reply, this is not a drop-in replacement for a tool that advertises it.

**Can it hand the chat to a person?**
No. Mochi does not describe a ticket queue or a person taking over the chat. Put the organizer contact in the persona rules, and have attendees reach that person themselves.

**Can the same bot answer on the event website and in Discord?**
Yes. One bot can use the website widget and chat channels such as Discord or Telegram. See the channel posts above for the setup steps that are specific to each platform.

**Is the conversation private?**
Memory and uploaded files stay on your server. Replies still go through Flatkey, so the model provider sees the messages and the passages used to answer them. That is the wrong setup for attendee lists or order details.

An event chatbot is worth hosting yourself when you already have the event details in writing, and you want attendees to ask those details in a chat you control. Set it up before doors open, check the retrieval with real questions, and read the privacy caveat before you share it.
