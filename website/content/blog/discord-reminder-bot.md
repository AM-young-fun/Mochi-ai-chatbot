---
title: "Self-Hosted Discord Reminder Bot for Scheduled Messages"
description: "A Discord reminder bot sends reminders in chats the bot already knows. Here is how scheduled messages work in Mochi, what they cost, and what they do not do."
published: "2026-12-10"
updated: "2026-12-10"
keywords: ["discord reminder bot","discord reminder","self-hosted discord reminder bot","scheduled messages discord bot","discord reminder bots"]
---

A Discord reminder bot sends a message back into a chat at a time you choose. It can be a one-time note, a daily check-in, or a repeating message on weekdays. Many reminder bots are hosted services built only for reminders. You can also host an AI chatbot that includes scheduled messages, if you want the schedule and the bot on a server you run.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you run on your own computer or a server. You set it up from a web dashboard and can put the same bot in [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [Slack](/blog/ai-chatbot-for-slack), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot) or a [website chatbot widget](/blog/chatbot-widget). Model replies come from [Flatkey]({{flatkey}}), Mochi's only model provider. The software has no subscription fee. You pay for model usage, and for hosting if you want the bot online all day.

## What a Discord reminder bot should do

The useful version lets you pick a chat, write the message, and choose when it should go out. A one-time reminder fires once. A repeating reminder comes back every day, on weekdays, weekly, or on a cron schedule you write. The time should follow the time zone of that chat, so "10am" means 10am where the people in the chat are.

That is a narrower job than some scheduling guides describe. Some of those guides are about scheduling a message that you send as yourself. A reminder bot is different: the bot sends the later message, as the bot. Mochi does not document welcome cards, join roles, or moderation. It also does not send scheduled messages to the website widget.

Mochi is an AI chatbot first. Scheduled messages are one feature on that bot, not a separate reminder-only product. If you want a bot whose only job is reminders, compare that narrower tool with what you need. If you already want a self-hosted AI chatbot in Discord, and you also want it to send a reminder later, the schedule is part of the same bot.

This is also different from a [Discord AI chatbot](/blog/discord-ai-chatbot) guide that focuses on connecting the bot and answering in the server. The reminder question is about messages the bot starts later, not about replies to a message someone just sent.

## How scheduled messages work in Mochi

Open a bot in the dashboard, then open **Schedule**. You can add a one-time message or a repeating one. The repeating choices are every day, weekdays, weekly, or any 5-field cron expression. The message is sent to a group or private chat the bot has already talked in. It is not sent to a chat the bot has never been in.

Times use the bot's time zone, which you set on the same page. Each chat can also have its own time zone, under **Time zone of each chat**. Scheduled messages, a chat request like "remind me at 10am", and the time the bot sees in its prompt all use that chat's zone. A chat without its own zone uses the bot's default.

There is a switch called **write it fresh each time**. When it is on, the bot writes each scheduled message in character, using your text as an instruction. When it is off, it sends the text as you wrote it. Use the plain text when the wording must stay exact. Use the fresh version when you want the bot to say it in its own voice.

People you tick under **Who can schedule by chatting** can also set this in chat. The docs give these examples: "remind me at 10am to drink a glass of water", "every weekday at 9 say good morning", "what reminders are there?", and "cancel the water reminder". For those people, the chat model gets tools to schedule, list, and cancel scheduled messages for the chat they are in. Anyone else does not get those tools. The bot is told to decline politely, and not to pretend it will remind them.

## Where the reminder can be sent

Scheduled messages go out through the channel's normal send. The same bot can be connected to Discord and to other chats, but the limits are not the same everywhere.

- On [Discord](/blog/discord-ai-chatbot), the scheduled message is sent by the bot into a group or private chat the bot has already talked in.
- [Telegram](/blog/telegram-ai-chatbot), [Slack](/blog/ai-chatbot-for-slack), [QQ](/blog/qq-ai-chatbot) and [LINE](/blog/line-ai-chatbot) use the same schedule feature. LINE push messages count against the monthly quota. QQ meters messages a bot starts itself, and those can be refused.
- The [website chatbot widget](/blog/chatbot-widget) cannot receive scheduled messages.

If the server was down and a run is more than an hour late, Mochi skips that run. It does not send the message late. For a reminder that has to arrive on time, keep the bot online. [Deploy it on a server]({{deploy}}) if it should stay up. [Railway]({{railway}}) is one click. The host sets that price.

## How to set up a Discord reminder bot

You need Mochi running, a Flatkey key, and a Discord chat the bot has already talked in.

1. Install Mochi on your computer, or deploy it on a server. The [setup guide]({{guide}}) and the [tutorial video]({{tutorial}}) walk through the install. The first time you open the dashboard, you choose an admin password.
2. Open **Flatkey API key**, create a key on [Flatkey]({{flatkey}}), paste it and click **Bind key**. Mochi verifies the key and stores it only on your server. New Flatkey accounts get $1 of free credit. Mochi does not take an existing OpenAI key.
3. Create a bot, or keep the first Mochi bot. Connect Discord with the bot token, and turn on **Message Content Intent**. The Discord post covers that connection.
4. Send a message in the Discord chat where the reminder should appear, so the bot has already talked there.
5. Open **Schedule**. Set the bot's time zone, and set a time zone for that chat if it should differ. Add a one-time or repeating message. Choose whether to write it fresh each time.
6. If people should set reminders by chatting, tick them under **Who can schedule by chatting**. Leave everyone else unticked.
7. Optional: under **Models & abilities**, set a **daily token budget**. Once the budget is reached, the bot goes quiet until the next UTC day.

If a label in the dashboard changes, trust the dashboard and the [setup guide]({{guide}}) over a blog post.

## What you pay, and where the messages go

Mochi itself is free under the MIT license. What costs money is the model that writes replies. Those models come from [Flatkey]({{flatkey}}), priced at least 20% below the model makers' official prices, with one key and one bill. Failed calls cost $0. Check current model prices on Flatkey before you choose a model. A server, including [Railway]({{railway}}), is billed by the host. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post breaks down those bills and how to cap them.

If **write it fresh each time** is on, the bot writes each scheduled message in character, using your text as an instruction. If it is off, the bot sends the text as you wrote it. Do not assume a monthly total. Check usage in **Usage & cost**.

This is not an offline, on-device model. Memory, knowledge files and settings stay on your server. To write a reply, Mochi still sends the conversation to the model through Flatkey. The [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains how to inspect, forget, or back up that memory.

## FAQ

**Can a Discord reminder bot send a repeating message?**
Yes. In Mochi, a scheduled message can be one-time or repeating: every day, weekdays, weekly, or a 5-field cron expression.

**Can anyone in the server set a reminder by chatting?**
No. Only people ticked under **Who can schedule by chatting** get the schedule tools. Anyone else gets a polite no, and the bot is told not to pretend it will remind them.

**Will the reminder arrive if the server was down?**
Not if the run is more than an hour late. Mochi skips a run that is more than an hour late. It does not send it later.

**Can the website widget receive a scheduled message?**
No. The website widget cannot receive scheduled messages. Use a chat channel the bot has already talked in.

**Is this the same as scheduling a Discord message as myself?**
No. A scheduled message from Mochi is sent by the bot, in a group or private chat the bot has already talked in. It is not a message scheduled to go out as you.

A Discord reminder bot is worth hosting yourself when you want the later message to come from a bot you run, and you want to decide who can schedule it and which time zone the chat uses. Connect Discord, let the bot talk in the chat once, then add the schedule and check the time zone before you rely on it.
