# Changelog

## Unreleased

- **Fixed: custom channel settings looked empty.** Opening a connected custom channel now shows the saved name and URIs, so one of them can be changed without typing the rest again. The shared secret is never sent to the browser; leaving it empty keeps the saved one.
- **Listening to audio:** voice messages and audio files sent on Telegram, WhatsApp, LINE, Discord, Slack, QQ and the custom channel are now transcribed when the bot answers (default `gemini-3.5-flash` on Flatkey), and the bot answers what was said like a typed message. The transcript replaces the "sent a voice message" note in the chat history. On Telegram, replying to a voice note and mentioning the bot makes it listen to that note. Length, size and model are set per bot under Models & abilities → Voice messages and audio. Calls show as `audio` in usage.
- **Fixed: files on Telegram.** Files sent as documents never reached the bot, so PDFs were ignored there.
- **Reading documents:** PDFs, Word (`.docx`) and text files sent on Telegram, WhatsApp, LINE, Discord, Slack, QQ and the custom channel (new `files` field) are now read when the bot answers, so it can summarize them or answer questions about them. The text is pulled out on the server, so a normal PDF costs only its text's tokens; a scanned PDF is read by a document model (default `gemini-3.5-flash`). The document stays with the chat for 30 minutes for follow-up questions. Size, characters per reply and model are set per bot under Models & abilities → Documents. Document-model calls show as `document` in usage.
- **Video understanding:** videos sent on Telegram, WhatsApp, LINE, Discord, Slack, QQ and the custom channel are now watched when the bot answers. A short clip goes whole to a video model (default `gemini-3.5-flash` on Flatkey, picture and sound); a longer one becomes stills for the vision model plus a transcript of its sound. The result feeds the normal reply. Clips are only downloaded when the bot answers, and size, length and model are set per bot under Models & abilities → Videos. Video-model calls show as `video` in usage.

## 0.4.5

- **Quieter in group chats:** when nobody addressed the bot, its instructions now say plainly that it is a guest, list the only three reasons to speak, and treat silence as the normal answer. Its name coming up in passing no longer counts as an invitation.
- **Self-knowledge:** the persona prompt says who it is rather than describing a role, mentions its avatar, and when vision is on the bot's own character picture is attached as its face with a note that it is not a message from the user.

## 0.4.4

- **Fixed summary shape:** a room summary is now asked for in three lines - start time (`YYYYMMDD hhmmss`), duration (`MM分SS秒`) and the people who spoke, followed by a 内容 line that attributes each thing to whoever said it. The memory pass computes the start time, span and participant list so the model only has to summarise the content.

## 0.4.3

- **Time in the summary:** the memory pass now receives each message's local time in the chat's zone and the current time, and its instructions require relative times in the room summary ("Thursday evening Mei said …") instead of leaving everything undated.

## 0.4.2

- **Time is part of the transcript:** each history line now starts with its local time in the chat's zone, and the memory pass receives each message's timestamp, so "who said what when" stops drifting.
- **`current_time` tool:** the bot can ask for the current UTC time, the chat's time zone and the local time there, instead of guessing.

## 0.4.1

- **Video, without a video model:** a clip in a chat is turned into a few stills with ffmpeg and those stills go to the bot's ordinary vision model (the Docker image now ships ffmpeg). No provider has to accept video; without ffmpeg the bot still gets the caption and the note that a video arrived. The custom channel already carries `video` entries; it now forwards the bytes to the brain too.

## 0.4.0

- **MCP server (`POST /mcp`):** Codex and Claude Code can now list bots, read a chat's recent messages and send a message as a bot. Streamable HTTP, bearer token via `MOCHI_MCP_TOKEN`. Setup: [docs/mcp.md](docs/mcp.md).

## 0.3.1

- **Who said what:** the group memory prompt now requires the room summary to attribute statements and opinions to the person who made them, and each person's facts/interests may only come from their own messages. A shared display name no longer makes two members interchangeable; a missing name falls back to the id.

## 0.3.0

- **WhatsApp channel:** connect a bot to WhatsApp through Meta's official Cloud API from the dashboard (access token, phone number ID, app secret and a verify token). Webhook signatures are checked, replies follow WhatsApp's 24-hour window, and groups work through Meta's Groups API. Setup: [docs/channels.md](docs/channels.md#whatsapp-official-cloud-api).
- **Custom channel protocol v2:** audio and video both ways. Optional send audio and send video URIs (voice replies go out as mp3), and `audio` (with `transcript`) and `video` (with `caption`) in callbacks. v1 bridges keep working.
- **Custom channel:** connect a bot to any chat system through your own bridge. You set a send message URI (plus optional send image and login URIs) and a shared secret; Mochi gives you a callback URI. Every request both ways is HMAC-signed JSON, with async or sync replies. Protocol: [docs/custom-channel.md](docs/custom-channel.md).
- **Honest channel errors:** a token check that can't reach Telegram, Discord, Slack or QQ (DNS, TLS, timeout, firewall, proxy page) now says so, instead of "rejected this token". Only a real 401/404 from the platform counts as a wrong token.
- **Proxy support:** set `HTTPS_PROXY` (e.g. Clash's `http://127.0.0.1:7890`) and Mochi's outbound HTTP, including Telegram polling, goes through it.

## 0.2.2

- **`npm run clean:rooms`:** removes the chat rooms that earlier versions stored as people (a group showing up in the People list and sharing one memory). Dry run by default; `-- --apply` deletes. Rooms and their summaries are untouched.

## 0.2.1

- **A room is not a person:** when a bridge can only send the room as the sender (some platforms do not expose the member), Mochi no longer stores the room in the people list and no longer shares one memory across the group; the tarot draw falls back to the display name so two members do not get the same card.

## 0.2.0

- **Multiple bots**, each with its own persona, models, abilities, budget, channels, memory and knowledge base. Create from presets: group-chat companion, Q&A / support, study buddy or blank.
- **Persona & description**: name, avatar, color, description, greeting, personality, tone, emoji, reply length, language, backstory, rules or a fully custom prompt. The description syncs to Telegram and Discord.
- **Knowledge base** for Q&A bots: PDF, Word, Markdown, text, CSV, JSON, HTML or web pages, with an "only answer from the knowledge base" mode.
- **Channels from the dashboard**: Discord, Telegram, Slack and **QQ** (official QQ Bot API), with token checks and pause/resume.
- **Flatkey API key from the dashboard**, verified before saving; model picker loaded from your Flatkey catalog, plus custom model IDs.
- **Languages**: dashboard, website widget and built-in replies in English, Português, 日本語 and 中文.
- Default models: DeepSeek for chat and memory, GPT for images, Claude for web search.

## 0.1.0

- First release: one bot for Discord, Telegram, Slack and the web, with memory, web search, image reading and a cost-control dashboard.
