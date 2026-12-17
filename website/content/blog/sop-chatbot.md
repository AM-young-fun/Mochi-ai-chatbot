---
title: "SOP Chatbot That Answers Staff From Your Procedures"
description: "An SOP chatbot answers staff from your written procedures. Here is how to set one up with Mochi, what it costs, and what it does not do."
published: "2026-12-08"
updated: "2026-12-17"
keywords: ["sop chatbot","sop ai chatbot","chatbot for sops","staff sop chatbot","sop chatbot for staff"]
---

An SOP chatbot answers staff questions from the standard operating procedures you already wrote: how to open, how to handle a refund, what to do when something goes wrong. A new hire can ask in plain words instead of hunting through a binder or texting the manager. Many tools that sell this job are hosted staff assistants. You can also host a narrower bot yourself, if the job is answering from procedures you control.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you run on your own computer or a server. You set it up from a web dashboard and can put the same bot in [Slack](/blog/ai-chatbot-for-slack), [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot), or a [website chatbot widget](/blog/chatbot-widget). It answers from a [knowledge base](/blog/knowledge-base-chatbot) you upload. Model replies come from [Flatkey]({{flatkey}}), Mochi's only model provider. The software has no subscription fee. You pay for model usage, and for hosting if you want the bot online all day.

## What an SOP chatbot should do

The useful version reads the procedures you give it, pulls the passages that match a question, and answers from those passages. If a staff member asks how to mix a cleaner or what to do with an unhappy customer, the reply should come from the written steps, not from a procedure the model invents.

That is a narrower job than a lot of SOP chatbot pages describe. Those write-ups often promise that every answer names the SOP step it used, or that the bot can open a ticket and hand the chat to a person. Mochi does not guarantee a source filename or a step number in each reply. What you can inspect is retrieval, in **Test retrieval**. Mochi also does not describe a ticket queue or a person taking over the chat.

It is also a different job from an [internal chatbot](/blog/internal-chatbot) for company policies and onboarding notes, or an [AI documentation assistant](/blog/ai-documentation-assistant) for product docs that customers and developers read. An SOP chatbot in this sense is for staff who need the steps for one task. If you need a tool that writes the SOP for you, that is a generator, not this setup. Mochi does not write your procedures.

If the procedure is missing, vague, or about safety, money, or legal risk, the bot should not improvise. Tell staff in the persona rules to ask the manager on duty when the answer is not in the files. Turn on **Only answer from the knowledge base** if the bot should stay inside those procedures.

## What you can put in the knowledge base

Start with the procedures people already follow: opening and closing, refunds, cleaning, incident steps, or a short checklist for a shift. In **Knowledge base** you can add PDF, Word, Markdown and other files, or import a public web page. Retrieval runs on your server. A page import has to be a public URL. An intranet page behind a login will not be fetched, so export it and upload the file.

Numbered steps work well because the question and the procedure use the same words. Keep alarm codes, passwords, safe combinations and bank details out of the files. Write where the code is kept instead.

Mochi does not document per-document access control at retrieval time. Anyone who can talk to a bot can ask about the files in that bot's knowledge base. If one site's procedures should not be visible to another site, run two bots. You can run more than one bot on the same install, each with its own persona, knowledge, channels, memory, models and daily budget.

## Where the staff can ask

The same SOP chatbot can live where the team already talks:

- [Slack](/blog/ai-chatbot-for-slack), if that is the workplace chat. Slack uses Socket Mode, so a public URL is not required.
- [Discord](/blog/discord-ai-chatbot) or [Telegram](/blog/telegram-ai-chatbot), if a shift or a crew already uses that room. In a Telegram group, turn Group Privacy off if the bot should remember the room, then remove the bot and add it again.
- [QQ](/blog/qq-ai-chatbot) or [LINE](/blog/line-ai-chatbot), if those are the rooms that matter.
- [WhatsApp](/blog/whatsapp-ai-chatbot), through Meta's official Cloud API, if staff already message a WhatsApp number.
- A [website chatbot widget](/blog/chatbot-widget) on an internal page, limited to your domains under **Allowed sites**.

[LINE](/blog/line-ai-chatbot) and [WhatsApp](/blog/whatsapp-ai-chatbot) both need a public HTTPS webhook, because those platforms deliver messages to your server. WhatsApp only allows free-form messages to someone who wrote to the number in the last 24 hours, so it is not a tool for outbound campaigns. Mochi does not document SMS, Instagram, Messenger, or Microsoft Teams. If the shift plan depends on those channels, this is not that product.

In **Persona**, set the name, greeting, tone and rules, and pick the Q&A / support preset when the job is answering from documents. The dashboard is available in English, Chinese, Japanese and Portuguese.

## How to set up an SOP chatbot

You need three things: Mochi running, a Flatkey key, and the procedures you want the bot to use.

1. Install Mochi on your computer, or deploy it on a server. The [setup guide]({{guide}}) and the [tutorial video]({{tutorial}}) walk through the install. The first time you open the dashboard, you choose an admin password. For a bot that should stay up all day, [deploy it on a server]({{deploy}}). [Railway]({{railway}}) is one click.
2. Open **Flatkey API key**, create a key on [Flatkey]({{flatkey}}), paste it and click **Bind key**. Mochi verifies the key and stores it only on your server. New Flatkey accounts get $1 of free credit. Mochi does not take an existing OpenAI key.
3. Click **New bot** and pick **Q&A / support bot**, or set the bot's type in **Persona**.
4. In **Knowledge base**, add the SOP files, or import a public page. Check a handful of real staff questions in **Test retrieval** and **Playground** before the bot is shared with a shift.
5. Turn on **Only answer from the knowledge base** if the bot should refuse questions that are not in those files.
6. Connect a channel, usually Slack or the chat tool the team already uses, and follow the in-dashboard guide.
7. Optional: under **Models & abilities**, turn off image reading or web search, and set a **daily token budget**. Once the budget is reached, the bot goes quiet until the next UTC day.

If a label in the dashboard changes, trust the dashboard and the [setup guide]({{guide}}) over a blog post.

## What you pay, and where the messages go

Mochi itself is free under the MIT license. What costs money is the model that writes replies. Those models come from [Flatkey]({{flatkey}}), priced at least 20% below the model makers' official prices, with one key and one bill. Failed calls cost $0. Check current model prices on Flatkey before you choose a model. A server, including [Railway]({{railway}}), is billed by the host. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post breaks down those bills and how to cap them.

This is not an offline, on-device model. Memory, knowledge files and settings stay on your server. To write a reply, Mochi still sends the conversation, including matching passages, to the model through Flatkey. Do not put procedures that contain secrets, or any file that must never leave your servers, into this bot.

Mochi also remembers people and rooms. The [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains how to inspect, forget, or back up that memory. Channel tokens and the Flatkey key are not included in a backup.

## FAQ

**Is an SOP chatbot the same as an internal chatbot?**
No. An [internal chatbot](/blog/internal-chatbot) answers staff from company documents such as policies and onboarding notes. An SOP chatbot in this post answers from the written steps for one task. They can run as two separate bots on the same install.

**Does it write the SOP for me?**
No. Mochi does not write or rewrite procedures. It answers from the files and public pages you give it.

**Will every answer name the SOP step?**
Not necessarily. You can inspect retrieval in **Test retrieval**, but replies are not guaranteed to cite a filename or a step number. If you need that citation style in every reply, this is not a drop-in replacement for a tool that advertises it.

**Can it open a ticket or hand the chat to a manager?**
No. Mochi does not describe a ticket queue or a person taking over the chat. Put the "ask the manager" rule in the persona, and have staff contact that person themselves.

**Is the conversation private?**
Memory and uploaded files stay on your server. Replies still go through Flatkey, so the model provider sees the messages and the passages used to answer them. That is the wrong setup for procedures that contain secrets.

An SOP chatbot is worth hosting yourself when you already have the procedures in writing, and you want staff to ask those steps in a chat you control. Set it up, check the retrieval, and read the privacy caveat before you share it with a shift.
