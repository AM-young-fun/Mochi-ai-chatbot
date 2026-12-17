---
title: "Web Search Chatbot You Host Yourself in Your Chat Apps"
description: "A web search chatbot looks up current facts online and answers with sources. See how a self-hosted Mochi bot decides when to search, and its limits."
published: "2026-12-17"
updated: "2026-12-17"
keywords: ["web search chatbot","chatbot with web search","ai chatbot with web search","chatbot with internet access","ai chatbot that searches the web"]
---

A web search chatbot can look up information on the live web before it answers, instead of relying only on what its model learned during training. That matters for questions about news, prices, dates, recent releases or anything else that changes. Many guides compare hosted assistants such as ChatGPT, Claude or Perplexity. You can also run a chatbot that searches the web yourself, inside the chat apps your group or customers already use.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you host on your own computer or a server. Web search is one of its built-in abilities, and it is on by default for new bots. The same bot can live in [Discord](/blog/discord-ai-chatbot), [Telegram](/blog/telegram-ai-chatbot), [Slack](/blog/ai-chatbot-for-slack), [QQ](/blog/qq-ai-chatbot), [LINE](/blog/line-ai-chatbot), [WhatsApp](/blog/whatsapp-ai-chatbot) or a [website chat widget](/blog/chatbot-widget). Model calls go through [Flatkey]({{flatkey}}), Mochi's only model provider.

## What a web search chatbot does

A language model only knows what was in its training data, plus what is in the conversation. Ask it about something that happened after training, and it may guess. A web search chatbot adds a search tool. When a question needs current or uncertain facts, the bot writes a search query, gets back a short answer with sources, and uses that to write its reply.

This is different from a [knowledge base chatbot](/blog/knowledge-base-chatbot). A knowledge base bot answers from documents you upload, such as help pages, policies or manuals. A web search looks outside, at public pages. The two can work together: your documents for your own facts, and the web for general current information.

It is also different from importing a web page into the knowledge base. Importing saves a page once, as it was at that moment. A web search runs when the question is asked.

## How Mochi decides to search the web

Mochi gives the chat model a `web_search` tool. The tool's description tells the model to use it for facts it is not sure about: news, prices, dates, recent events, who, what or where questions, or anything after its training data. The bot's instructions add that when a question needs current or factual information it is unsure about, it should search instead of guessing.

So the chat model decides, message by message, whether to search. Mochi does not search for every message, and it does not offer a command that forces a search.

When the model calls the tool, this is what happens:

1. **The query is cleaned.** Search queries are written by the model, so Mochi keeps them short and, while its prompt-injection safeguard is on (the default), removes URLs, email addresses and long token-like strings.
2. **The search runs through Flatkey.** A search model, `claude-haiku-5-5` by default, searches the web and writes a short grounded answer, at most about 120 words, and says so if sources disagree. No separate search API key is needed.
3. **A second route is tried if the first fails.** By default Mochi uses Anthropic's native web search format. If that fails, it tries OpenAI's web search format once. If both fail, the bot is told the search failed and to say it could not verify the answer.
4. **The reply is written.** The chat model gets the search answer and up to 4 sources, then writes the reply in the bot's persona and language.

After a reply that used search, Mochi adds up to 3 source links at the end, each marked with a link icon, so people can check where the facts came from.

## Web search and your knowledge base

Search, your documents and chat history are separate tools, and the bot can use more than one for a single reply:

| Tool | What it looks at | Limit per reply |
|---|---|---|
| `web_search` | The live web, through Flatkey | Searches per reply, 2 by default, from 1 to 5 |
| `search_knowledge` | Documents you uploaded to that bot | Up to 3 lookups |
| `search_history` | Older messages in the same chat | Up to 3 lookups |

If the knowledge base is enabled and **Only answer from the knowledge base** is on, web search is switched off for that bot, and the model is not given the web search tool. That mode is meant for support bots that should stay inside your own documents. The [knowledge base chatbot](/blog/knowledge-base-chatbot) post explains it.

If web search is turned off and the bot is not in that strict mode, its instructions say it can't browse the web, and that it should say so if someone asks for live information.

## How to set up a web search chatbot with Mochi

1. Install Mochi on your computer, or deploy it on a server. The [setup guide]({{guide}}) and the [tutorial video]({{tutorial}}) walk through the install. For a bot that should stay up all day, [deploy it on a server]({{deploy}}). [Railway]({{railway}}) is one click.
2. Open **Flatkey API key**, create a key on [Flatkey]({{flatkey}}), paste it and click **Bind key**. New Flatkey accounts get $1 of free credit.
3. Connect at least one channel under **Channels**.
4. Open **Models & abilities**. Web search is on by default. Check the search model, and set how many searches one reply may use.
5. If the bot should answer only from your documents, turn on **Only answer from the knowledge base** instead. Web search will not run in that mode.
6. Ask the bot a question about something recent, such as a news event or a current price, and check the reply and the source links. Then ask a question your documents already answer, to see which source it uses.

If a label in the dashboard changes, trust the dashboard and the [setup guide]({{guide}}) over a blog post.

## Limits worth knowing

- **The model decides.** The bot searches when the chat model judges that a question needs it. It may search when you did not expect it, or skip a search you thought it needed.
- **Sources can disagree or be wrong.** The search step is told to say when sources disagree, but a web page can still be out of date or mistaken. Open the links when the answer matters.
- **Search is not page browsing.** The search model returns a short answer and sources. Mochi does not document opening a link someone pastes and reading the whole page.
- **Strict knowledge mode turns it off.** A bot set to answer only from its knowledge base does not search the web.
- **It is not a research agent.** With a small cap on searches per reply, it suits quick factual lookups, not long investigations.

## Cost and privacy

Each search is one search-model call, recorded as `search` in usage. Searches count toward the bot's daily token budget, together with chat, memory, image and video calls. Once the budget is reached, the bot goes quiet until the next UTC day. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post breaks down what each ability adds.

Mochi itself is free under the MIT license. You pay for model usage, and for hosting if you use a host. The models come from [Flatkey]({{flatkey}}), priced at least 20% below the model makers' official prices, with one key and one bill.

Memory, knowledge files and settings stay on your server, as the [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains. When the bot searches, though, the search query goes to the search model through Flatkey, and the conversation goes to the model provider to write the reply. Mochi shortens and cleans model-written queries, but do not treat a search as private.

## FAQ

**Can an AI chatbot search the web?**
Yes, if it has a search tool. In Mochi, web search is on by default, and the chat model calls it when a question needs current or uncertain facts.

**Does the bot show its sources?**
After a reply that used web search, Mochi adds up to 3 source links at the end of the reply.

**Do I need a separate search API key?**
No. Mochi runs web search through your Flatkey key, so there is no separate search vendor to sign up with.

**Can I turn web search off?**
Yes, per bot under **Models & abilities**. It is also off while the knowledge base is enabled and **Only answer from the knowledge base** is on.

**How many searches can one reply use?**
Two by default. You can set the limit from 1 to 5 searches per reply.

## Sources

- [Mochi README](https://github.com/AM-young-fun/Mochi-ai-chatbot/blob/main/README.md): web search through Flatkey with sources, no separate search API key, one search-model call per search, strict knowledge mode turns web search off.
- [Mochi web search code](https://github.com/AM-young-fun/Mochi-ai-chatbot/blob/main/src/abilities/search.ts): search modes, fallback route, short grounded answer, sources.
- [Mochi reply code](https://github.com/AM-young-fun/Mochi-ai-chatbot/blob/main/src/core/brain.ts): when the web search tool is offered, search limits, source links on replies.
- [Mochi bot settings code](https://github.com/AM-young-fun/Mochi-ai-chatbot/blob/main/src/core/bots.ts): default search model, default searches per reply.

A web search chatbot is useful when people ask about things that change and you want the bot to check instead of guess. Turn search on where current facts matter, keep it off where the bot should stay inside your documents, and read the source links on answers that count.
