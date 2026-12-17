---
title: "AI Chatbot for Education From Your Course Materials"
description: "An AI chatbot for education answers from your course materials. Here is how to set one up with Mochi, what it costs, and what it does not do."
published: "2026-12-04"
updated: "2026-12-17"
keywords: ["ai chatbot for education","education chatbot","chatbot for education","course materials chatbot","ai chatbot for online courses"]
---

An AI chatbot for education is a bot students or a class can ask about the materials you already teach from: a syllabus, lecture notes, a reading list, or the same questions that already land in a course Discord or Telegram group. Many options are hosted classroom assistants or campus-wide tools. You can also host one yourself.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you run on your own computer or a server. You set it up from a web dashboard and can put the same bot in [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [Slack](/blog/ai-chatbot-for-slack), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot), or a [website chatbot widget](/blog/chatbot-widget). It answers from a [knowledge base](/blog/knowledge-base-chatbot) you upload, and can keep a [memory](/blog/ai-chatbot-with-memory) you can inspect. Model replies come from [Flatkey]({{flatkey}}), Mochi's only model provider. The software has no subscription fee. You pay for model usage, and for hosting if you want the bot online all day.

## What an AI chatbot for education should do

The useful version answers from course materials you already trust. A student asks how a concept was defined in the notes, or where an assignment deadline is, and the bot should pull the matching passages and reply from those, instead of inventing a rule that was never written down.

That is a narrower job than a lot of "AI chatbot for education" pages describe. Those write-ups often add lesson planning, quizzes, grade books, progress dashboards, or a plugin inside a learning management system. Mochi does not describe those workflows, and it is not a documented Canvas, Moodle, or Google Classroom plugin.

It is also a different job from an [AI documentation assistant](/blog/ai-documentation-assistant) on a public product docs site, or an [internal chatbot](/blog/internal-chatbot) for staff policies. An AI chatbot for education is usually for a class, a cohort, or a course site, answering from materials you choose to give it.

If you need a campus-wide licensed assistant, an LMS-native tutor, or a tool that writes lesson plans, a hosted education product is a better match than this setup. Mochi is a chatbot you host, with a knowledge base, not a school platform.

## What Mochi can do with course materials

Start with the files people already study from: PDF, Word, Markdown, or a public web page. In **Knowledge base** you upload those sources. Retrieval runs on your server. A private or login-only URL will not be fetched, so a course site behind a login needs to be exported and uploaded as files. If the bot should stay inside those documents and not guess, turn on **Only answer from the knowledge base**. The [knowledge base chatbot](/blog/knowledge-base-chatbot) post covers how to check answers in **Test retrieval** and **Playground**.

Replies are not guaranteed to cite a filename in the chat. What you can inspect is retrieval. If every answer must show a source link the way some classroom assistants do, do not treat Mochi as a drop-in replacement for that feature.

Mochi does not document per-document access control at retrieval time. Anyone who can talk to a bot can ask about the files in that bot's knowledge base. If two courses should not share materials, run two bots. You can run more than one bot on the same install, each with its own persona, knowledge, channels, memory, models and daily budget.

The same bot can talk where the class already is:

- [Discord](/blog/discord-ai-chatbot) or [Telegram](/blog/telegram-ai-chatbot), if that is the course server or group. In a Telegram group, turn Group Privacy off if the bot should remember the room, then remove the bot and add it again.
- [Slack](/blog/ai-chatbot-for-slack), if the cohort already works there. Slack uses Socket Mode, so a public URL is not required.
- [QQ](/blog/qq-ai-chatbot) or [LINE](/blog/line-ai-chatbot), if those are the rooms that matter.
- [WhatsApp](/blog/whatsapp-ai-chatbot), through Meta's official Cloud API, if students already message a WhatsApp number.
- A [website chatbot widget](/blog/chatbot-widget) on a course page, limited to your domains under **Allowed sites**.

[LINE](/blog/line-ai-chatbot) and [WhatsApp](/blog/whatsapp-ai-chatbot) both need a public HTTPS webhook, because those platforms deliver messages to your server.

In **Persona**, set the name, greeting, tone and rules, and pick the Q&A / support preset when the job is answering from documents. The dashboard is available in English, Chinese, Japanese and Portuguese.

Image reading and web search are optional. Under **Models & abilities** you can turn either off if the bot should stay closer to the course files. Mochi also remembers people and rooms; the [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains how to inspect, forget, or back up that memory. Channel tokens and the Flatkey key are not included in a backup.

## What you need before the class can ask

You need three things:

1. **Mochi running.** The [setup guide]({{guide}}) covers a one-line install on your computer. For a bot that should stay up all day, [deploy it on a server]({{deploy}}). [Railway]({{railway}}) is one click.
2. **A Flatkey key.** Open **Flatkey API key** in the dashboard, create a key on [Flatkey]({{flatkey}}), paste it and bind it. Mochi verifies the key and stores it only on your server. New Flatkey accounts get $1 of free credit. Mochi does not take an existing OpenAI key.
3. **The course materials, in a form you can upload.** Export what you want the bot to use, and leave out anything that should not be in the same knowledge base, including student records.

You can try this on your own computer first. The [tutorial video]({{tutorial}}) walks through the same path. The bot is only online while that computer is on. Put it on a server before you share it with a class.

## How to set up an AI chatbot for education

1. Install Mochi on your computer, or deploy it on a server. The first time you open the dashboard, choose an admin password.
2. Bind your [Flatkey]({{flatkey}}) key.
3. Click **New bot** or use the first bot. In **Persona**, set the name, greeting, tone and rules, and pick the Q&A / support preset.
4. In **Knowledge base**, upload the course files. Check a handful of real questions in **Test retrieval** and **Playground** before anyone else uses the bot.
5. Turn on **Only answer from the knowledge base** if the bot should refuse questions that are not in those files.
6. Connect a channel the class already uses, and follow the in-dashboard guide for that channel.
7. Optional: under **Models & abilities**, turn off image reading or web search, and set a **daily token budget**. Once the budget is reached, the bot goes quiet until the next UTC day.

If a label in the dashboard changes, trust the dashboard and the [setup guide]({{guide}}) over a blog post.

## What you pay, and where the messages go

Mochi itself is free under the MIT license. What costs money is the model that writes replies. Those models come from [Flatkey]({{flatkey}}), priced at least 20% below the model makers' official prices, with one key and one bill. Failed calls cost $0. Check current model prices on Flatkey before you choose a model. A server, including [Railway]({{railway}}), is billed by the host. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post breaks down those bills and how to cap them.

This is not an offline, on-device model. Memory, knowledge files and settings stay on your server. To write a reply, Mochi still sends the conversation, including matching passages, to the model through Flatkey. Do not put student records, unpublished exams, or any course material that must never leave your servers into this bot.

## FAQ

**Does an AI chatbot for education replace a learning management system?**
No. Mochi is not a documented plugin for Canvas, Moodle, or Google Classroom. It does not grade work or keep a grade book. It answers from files you upload, in a chat channel you connect.

**Can I keep one course's materials away from another class?**
Use a separate bot for each group of files. Mochi does not document per-document access control, so everyone who can talk to a bot can ask about that bot's knowledge base.

**Will students see a source filename in every answer?**
Not necessarily. You can inspect retrieval in **Test retrieval**, but replies are not guaranteed to cite a filename. If you need that citation style, this is not a drop-in replacement.

**Is the conversation private?**
Memory and uploaded files stay on your server. Replies still go through Flatkey, so the model provider sees the messages and the passages used to answer them. That is the wrong setup for records or drafts that must never leave your servers.

**Do I need to know how to code?**
No. You install Mochi, bind a Flatkey key, upload the materials, and follow the channel guide in the dashboard.

An AI chatbot for education is worth hosting yourself when you already have the course materials, and you want the answers, the memory and the model choice under your control. Set it up, check the retrieval, and read the privacy caveat before you share the bot with a class.
