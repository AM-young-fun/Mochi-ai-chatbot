---
title: "University Chatbot That Answers From Your Campus Docs"
description: "A university chatbot answers from your catalog and campus policies. Here is how to set one up with Mochi, what it costs, and what it does not do."
published: "2026-12-07"
updated: "2026-12-15"
keywords: ["university chatbot","campus chatbot","college chatbot","university faq chatbot","chatbot for university website"]
---

A university chatbot answers questions about a campus from the catalog, student handbook, housing policies, office hours and other pages you already publish. Prospective students, current students and visitors often ask the same questions after the office has closed. Many tools that fill this job are licensed campus platforms with admissions messaging and student records. You can also host a narrower bot yourself, if the job is answering from documents you control.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you run on your own computer or a server. You set it up from a web dashboard and can put the same bot in a [website chatbot widget](/blog/chatbot-widget), [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [Slack](/blog/ai-chatbot-for-slack), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot), or [WhatsApp](/blog/whatsapp-ai-chatbot). It answers from a [knowledge base](/blog/knowledge-base-chatbot) you upload. Model replies come from [Flatkey]({{flatkey}}), Mochi's only model provider. The software has no subscription fee. You pay for model usage, and for hosting if you want the bot online all day.

## What a university chatbot should do

The useful version of this bot reads the material you give it, pulls the passages that match a question, and answers from those passages instead of inventing a deadline or a fee it never saw.

That is a narrower job than a lot of university chatbot pages describe. Those write-ups often add live student record lookups, admissions CRMs, text message campaigns, WhatsApp business inboxes, or a connection to a student information system so the bot can say how many credits someone has left. Mochi does not describe those workflows, and it does not document a Banner, PeopleSoft, Workday, or other campus-system plugin.

It is also a different job from an [AI chatbot for education](/blog/ai-chatbot-for-education) that answers a class from course materials, or an [internal chatbot](/blog/internal-chatbot) for staff documents. A university chatbot in this sense sits on a public program page or a student services site and answers from the catalog and policies you choose to publish.

If you need a campus-wide licensed assistant that texts applicants, looks up a student's own record, or lives inside an enrollment platform, a higher-education product built for that work is a better match than this setup. Mochi is a chatbot you host, with a knowledge base, not a student information system.

## What you can put in the knowledge base

Start with files and public pages people already use: a program catalog, a student handbook, housing and dining policies, tuition and fee tables you already publish, office hours, or a public FAQ. In **Knowledge base** you can add PDF, Word, Markdown and other files, or import a public web page. Retrieval runs on your server. A page import has to be a public URL; Mochi will not fetch a private or login-only portal. Export those pages as files if you want them included.

If the bot should stay inside those documents and not guess, turn on **Only answer from the knowledge base**. The [knowledge base chatbot](/blog/knowledge-base-chatbot) post covers how to check answers in **Test retrieval** and **Playground**. Replies are not guaranteed to cite a filename in the chat. What you can inspect is retrieval.

Mochi does not document per-document access control at retrieval time. Anyone who can talk to a bot can ask about the files in that bot's knowledge base. If undergraduate admissions and a graduate program should not share the same answers, run two bots. You can run more than one bot on the same install, each with its own persona, knowledge, channels, memory, models and daily budget.

Do not upload student records, application files, unpublished admissions decisions, or any document that must never leave your servers. More on that below.

## Where the bot can talk

The same university chatbot can live where people already ask questions:

- A [website chatbot widget](/blog/chatbot-widget) on a department or campus site, limited to your domains under **Allowed sites**.
- [Slack](/blog/ai-chatbot-for-slack), if a staff or student services team already works there. Slack uses Socket Mode, so a public URL is not required.
- [Discord](/blog/discord-ai-chatbot) or [Telegram](/blog/telegram-ai-chatbot), if that is the community for a department, club, or orientation group. In a Telegram group, turn Group Privacy off if the bot should remember the room, then remove the bot and add it again.
- [QQ](/blog/qq-ai-chatbot) or [LINE](/blog/line-ai-chatbot), if those are the rooms that matter.
- [WhatsApp](/blog/whatsapp-ai-chatbot), through Meta's official Cloud API, if students or applicants already message a WhatsApp number.

LINE and WhatsApp both need a public HTTPS webhook, because those platforms deliver messages to your server. Mochi does not document SMS, Instagram, Messenger, or Microsoft Teams. If your campus plan depends on those channels, this is not that product.

In **Persona**, set the name, greeting, tone and rules, and pick the Q&A / support preset when the job is answering from documents. The dashboard is available in English, Chinese, Japanese and Portuguese.

## How to set up a university chatbot

You need three things: Mochi running, a Flatkey key, and the documents you want the bot to use.

1. Install Mochi on your computer, or deploy it on a server. The [setup guide]({{guide}}) and the [tutorial video]({{tutorial}}) walk through the install. The first time you open the dashboard, you choose an admin password. For a bot that should stay up all day, [deploy it on a server]({{deploy}}). [Railway]({{railway}}) is one click.
2. Open **Flatkey API key**, create a key on [Flatkey]({{flatkey}}), paste it and click **Bind key**. Mochi verifies the key and stores it only on your server. New Flatkey accounts get $1 of free credit. Mochi does not take an existing OpenAI key.
3. Click **New bot** and pick **Q&A / support bot**, or set the bot's type in **Persona**.
4. In **Knowledge base**, add the catalog, handbook and policy files, or import public pages. Check a handful of real questions in **Test retrieval** and **Playground** before the bot is public.
5. Turn on **Only answer from the knowledge base** if the bot should refuse questions that are not in those files.
6. Connect a channel, usually the website widget or the chat tool your team already uses, and follow the in-dashboard guide.
7. Optional: under **Models & abilities**, turn off image reading or web search, and set a **daily token budget**. Once the budget is reached, the bot goes quiet until the next UTC day.

If a label in the dashboard changes, trust the dashboard and the [setup guide]({{guide}}) over a blog post.

## What you pay, and where the messages go

Mochi itself is free under the MIT license. What costs money is the model that writes replies. Those models come from [Flatkey]({{flatkey}}), priced at least 20% below the model makers' official prices, with one key and one bill. Failed calls cost $0. Check current model prices on Flatkey before you choose a model. A server, including [Railway]({{railway}}), is billed by the host. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post breaks down those bills and how to cap them.

This is not an offline, on-device model. Memory, knowledge files and settings stay on your server. To write a reply, Mochi still sends the conversation, including matching passages, to the model through Flatkey. Do not put student records, applications, or any campus file that must never leave your servers into this bot.

Mochi also remembers people and rooms. The [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains how to inspect, forget, or back up that memory. Channel tokens and the Flatkey key are not included in a backup.

## FAQ

**Is a university chatbot the same as a course chatbot?**
No. An [AI chatbot for education](/blog/ai-chatbot-for-education) answers a class from course materials. A university chatbot in this post answers from campus catalog and policy documents you publish. They can run as two separate bots on the same install.

**Can it look up a student's own record or application status?**
No. Mochi does not document a connection to a student information system, an applicant portal, or a live enrollment database. It answers from the files and public pages you give it.

**Can it text applicants or talk on WhatsApp?**
It does not document SMS campaigns. It can talk on [WhatsApp](/blog/whatsapp-ai-chatbot) through Meta's official Cloud API, but WhatsApp only allows free-form messages to someone who wrote to the number in the last 24 hours, so it is not a tool for outbound campaigns. It can also live in a website widget, Discord, Telegram, Slack, QQ, or LINE.

**Will every answer cite the source page?**
Not necessarily. You can inspect retrieval in **Test retrieval**, but replies are not guaranteed to cite a filename. If you need that citation style, this is not a drop-in replacement for a campus platform that advertises it.

**Is the conversation private?**
Memory and uploaded files stay on your server. Replies still go through Flatkey, so the model provider sees the messages and the passages used to answer them. That is the wrong setup for student records or drafts that must never leave your servers.

A university chatbot is worth hosting yourself when you already have the catalog and policies in writing, and you want a bot that answers from those documents under your control. Set it up, check the retrieval, and read the privacy caveat before you put it on a public page.
