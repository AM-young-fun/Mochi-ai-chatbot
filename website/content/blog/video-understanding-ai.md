---
title: "Video Understanding AI in a Chatbot You Host Yourself"
description: "Video understanding AI reads what happens in a video. Here is how a self-hosted Mochi chatbot watches clips people send in chat, and the limits to set."
published: "2026-12-15"
updated: "2026-12-15"
keywords: ["video understanding ai","video understanding","ai that can watch videos","multimodal chatbot","ai video analysis"]
---

Video understanding AI reads what happens in a video: what is on screen, what people do, and what is said. Most guides describe a website or app where you upload a file or paste a link. A chat bot has a smaller job. Someone sends a clip in a conversation, and the bot should answer as if it had seen it. You can run that kind of bot yourself.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you host on your own computer or a server. When someone sends it a video on [Telegram](/blog/telegram-ai-chatbot), [WhatsApp](/blog/whatsapp-ai-chatbot), [LINE](/blog/line-ai-chatbot), [Discord](/blog/discord-ai-chatbot), [Slack](/blog/ai-chatbot-for-slack), QQ or the custom channel, the bot can watch the clip before it replies. Model calls go through [Flatkey]({{flatkey}}), Mochi's only model provider.

## What video understanding AI means in a chat

Video understanding is about reading a video, not making one. A video generator turns a prompt into a new clip. A video understanding model takes an existing clip and describes what happens in it.

In a chat, people send short clips all the time: a product that arrived damaged, a machine making a strange noise, a screen recording of an error, a pet doing something odd. A bot that only sees the caption has to guess. A bot that can read the clip can answer the question the person actually asked about it.

Mochi does not turn the bot into a video library tool. It reads the clip that came with the message, then writes a normal reply in the bot's own persona.

## How Mochi reads a video

Every channel that receives video hands the clip to Mochi without downloading it. The clip is only fetched when the bot decides to answer, and only one clip is read per answer. What happens next depends on the clip:

1. **Too big.** A clip over **Largest video (MB)**, 20 MB by default, is never downloaded. The bot is told it is too big and asks for a shorter clip or a screenshot if it matters.
2. **Short clip.** A clip up to **Watch whole clips up to**, 60 seconds by default, goes whole to the **video model**. The default is `gemini-3.5-flash` on Flatkey. It watches the picture, listens to the sound, and writes a description that covers what happens in time order, the speech, and any text on screen.
3. **Longer clip, or a clip the video model refuses.** ffmpeg pulls up to 6 stills from the clip for the vision model, and the sound is turned into a small mp3 that the video model transcribes. Only the first **Look at long clips up to** seconds, 300 by default, are read.

The description, stills or transcript are passed to the chat model as part of what the person sent, marked as content rather than instructions. The chat model and the persona then write the reply as usual. When the bot only looked at stills, its instructions tell it not to claim it watched the moving video. When it only saw the start of a long clip, it is told to say so if it matters.

A short clip over about 14 MB is not sent whole to the video model either; it goes through the stills path.

## Where videos can be sent

| Channel | Videos |
|---|---|
| Telegram | Read when the bot answers. Telegram bots can't download files over 20 MB, whatever the cap says. |
| WhatsApp | Read when the bot answers, through the official Cloud API. |
| LINE, Discord, Slack, QQ | Read when the bot answers. |
| Custom channel | Read when the bot answers, if your bridge sends the video. |
| Website widget | Not listed among the channels that hand videos to the bot. |

Voice messages are different. Mochi has no speech-to-text for voice messages, so they still arrive as text notes.

## How to set up video understanding in Mochi

You need Mochi running, a Flatkey key, and at least one connected channel that receives video.

1. Install Mochi on your computer, or deploy it on a server. The [setup guide]({{guide}}) and the [tutorial video]({{tutorial}}) walk through the install. For a bot that should stay up all day, [deploy it on a server]({{deploy}}). [Railway]({{railway}}) is one click.
2. Open **Flatkey API key**, create a key on [Flatkey]({{flatkey}}), paste it and click **Bind key**. New Flatkey accounts get $1 of free credit.
3. Connect a channel under **Channels**, for example Telegram or Discord.
4. Open **Models & abilities**, then **Videos**. Video reading is on by default. Check the video model, the size cap, the length for whole clips, and how far into long clips the bot looks.
5. If you run Mochi without Docker, make sure ffmpeg is installed. The Docker image ships ffmpeg. Without it, only short clips sent whole to the video model are read.
6. Send the bot a short clip with a question, and read the reply. Then try a longer clip and a file over the size cap to see how each is handled.

If a label in the dashboard changes, trust the dashboard and the [setup guide]({{guide}}) over a blog post.

## Limits worth knowing

- **One clip per answer.** If several videos arrive together, only one is read for that reply.
- **Long clips are cut.** Only the first part, 300 seconds by default, is looked at.
- **Stills are not the moving video.** A long clip is read from a few frames and its sound, so a quick moment between frames can be missed.
- **Size caps apply.** Large files are refused before download, and Telegram has its own 20 MB download limit.
- **It is not a summarizer for links.** Mochi reads videos people send in the chat. It is not a tool for pasting a YouTube link and getting notes.

## Cost, memory and privacy

Video is the most expensive kind of input, which is why every step has a cap. Video-model calls show as `video` in usage and count toward the bot's daily token budget. Once the budget is reached, the bot goes quiet until the next UTC day.

Mochi itself is free under the MIT license. You pay for model usage, and for hosting if you use a host. The models come from [Flatkey]({{flatkey}}), priced at least 20% below the model makers' official prices, with one key and one bill. Failed calls cost $0. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post breaks down the bills.

Memory, knowledge files and settings stay on your server, as the [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains. To answer, Mochi still sends the conversation, and what it read from the clip, to the model through Flatkey. Do not send videos that must never leave your servers.

## FAQ

**Can an AI chatbot watch a video I send it?**
Yes, if the bot supports video. Mochi reads videos sent on Telegram, WhatsApp, LINE, Discord, Slack, QQ and the custom channel when it answers.

**Does the bot hear the sound in a video?**
For a short clip, the video model watches the picture and listens to the sound together. For a longer clip, the sound is transcribed separately and the picture is read from stills.

**What happens with a large video?**
A clip over the size cap, 20 MB by default, is not downloaded, and the bot asks for a shorter clip or a screenshot if it matters.

**Can I turn video reading off?**
Yes. Video settings are per bot under **Models & abilities**, then **Videos**. With no video model set, the bot reads stills only.

**Does Mochi make videos?**
No. Mochi reads videos people send. It does not generate video.

Video understanding AI is useful in a chat bot when people send clips and expect an answer about them. A bot that can read those clips does not have to guess from a caption. Set the caps to match your chats, send a few test clips, and check the replies and the usage before you rely on it.
