---
title: "Multilingual Chatbot That Replies in the User's Language"
description: "A multilingual chatbot answers people in the language they write in. See how a self-hosted Mochi bot does it and why retrieval needs translated docs."
published: "2026-12-16"
updated: "2026-12-16"
keywords: ["multilingual chatbot","multilingual ai chatbot","chatbot in multiple languages","knowledge base translation"]
---

A multilingual chatbot answers people in the language they write in, instead of making everyone use one language. For a bot that chats casually, the language model does most of that work. For a bot that must answer from your own documents, there is a second problem: finding the right passage when the question and the document are written in different languages. You can run a multilingual chatbot yourself and handle both parts.

[Mochi]({{github}}) is a free, open source (MIT) AI chatbot you host on your own computer or a server. It replies in each user's language by default, and its [knowledge base](/blog/knowledge-base-chatbot) can store each uploaded document in English, Simplified Chinese, Brazilian Portuguese and Japanese. Model calls go through [Flatkey]({{flatkey}}), Mochi's only model provider.

## What a multilingual chatbot has to get right

A chatbot that talks to people in more than one language has two separate jobs.

The first is the reply. The model has to understand the question and write the answer in the same language, with the right tone. For many languages the chat model handles this without special setup.

The second is retrieval. If the bot answers from documents, it first looks for passages that match the question. That search compares the words and characters in the question with the words and characters in the documents. A question written in Chinese characters has little in common with an English paragraph, even when they mean the same thing. So a bot can reply fluently in the user's language and still miss the passage that holds the answer.

If you host the bot yourself, it helps to know which part is automatic and which part needs a setting.

## How Mochi handles languages

Mochi has a few language settings, and they do different things.

- **Reply language.** In **Persona**, the language setting is `auto` by default, which tells the bot to reply in the language the person writes in. You can also set a fixed language, and the bot then always replies in it unless someone explicitly asks for another language.
- **Dashboard and built-in replies.** The dashboard, the website widget and the few replies Mochi writes without calling a model are available in English, Portuguese, Japanese and Chinese. A built-in reply, such as the note that the daily budget is used up, is picked by the language of the user's message.
- **Knowledge retrieval.** Mochi searches your documents on your own server with text matching, not embeddings. That avoids extra model calls, but the search works one language at a time.
- **Knowledge translation.** An optional setting stores each upload in all four languages, so retrieval can find a passage in the language the person asked in.

The README says bots reply in each user's language. That is about the reply. It does not mean the document search understands every language on its own.

## Why knowledge retrieval needs translated documents

Mochi's search uses a trigram index: it compares short runs of three characters between the question and the stored passages. The README says this works for English, Chinese, Japanese, Korean and more, and it needs no embedding calls. Trigrams match text that shares characters. They do not translate meaning from one language into another.

The code that adds translation explains the problem directly: a Chinese question finds nothing in an English document. If your documents are in English and a customer asks in Japanese, the search may return nothing useful, and a strict support bot may then send its fallback message even though the answer is in your files.

The translation option deals with this at upload time, not at question time. When it is on, each new document is translated once into the other languages and stored next to the original. Later questions can then match a passage that is already in their language.

## How to set up a multilingual chatbot with Mochi

You need Mochi running and a Flatkey key. The translation step needs the Flatkey key too, because translation is a model call.

1. Install Mochi on your computer, or deploy it on a server. The [setup guide]({{guide}}) and the [tutorial video]({{tutorial}}) walk through the install. For a bot that should stay online, [deploy it on a server]({{deploy}}). [Railway]({{railway}}) is one click.
2. Bind your [Flatkey]({{flatkey}}) key in the dashboard. New Flatkey accounts get $1 of free credit.
3. In **Persona**, leave the language on `auto` if the bot should reply in each user's language, or pick one language if every reply should use it.
4. In **Knowledge base**, turn on **Translate uploads into every language** if people will ask in a different language from the one your documents use. This is off by default.
5. Add your documents in **Knowledge base**: files, pasted text or a public web page. Translation happens when a document is added, so turn the setting on first.
6. Use **Test retrieval** with real questions in each language you expect, then ask the same questions in **Playground** and read the answers.

If a label in the dashboard changes, trust the dashboard and the [setup guide]({{guide}}) over a blog post.

## What the translation setting does

With the setting on, Mochi guesses the language of each new document: English, Chinese, Japanese or Portuguese. It then translates the document into the other three and saves each translation as its own document, with the language code added to the title, for example `[ja]`. The translation keeps the Markdown structure and leaves product names, URLs and code as they are.

A few details matter in practice:

- **Only new uploads.** The translation runs when a document is added. Documents added before you turned the setting on are not translated by the switch itself.
- **Separate copies.** Removing a document removes that one document. If you replace an outdated policy, check the translated copies of it as well, so an old translation does not stay searchable.
- **Failed translations are skipped.** If one translation fails, the original document is still kept, and the failure is written to the log.
- **Four languages.** The translated copies are English, Simplified Chinese, Brazilian Portuguese and Japanese. This setting does not add translated copies in other languages.

The translation model is the bot's memory model unless another one is set.

## Where a multilingual chatbot can still go wrong

- **Other languages.** A reply can be written in a language that has no translated copy of your documents. For questions in those languages, test retrieval before you rely on the answers, especially in strict mode.
- **Numbers and names.** Check prices, dates, opening hours and product names in the translated copies. A translation is model output, and these are the details customers act on.
- **Stale copies.** Translations are snapshots made at upload time. When the source changes, the copies need to change with it.
- **Fallback messages.** In strict mode, the fallback message is translated to the user's language if needed, but write it clearly so the translated version still makes sense.

For checking retrieval in general, see the [knowledge base chatbot](/blog/knowledge-base-chatbot) post. The same language setup applies wherever the bot talks, including a [website chatbot widget](/blog/chatbot-widget), [WhatsApp](/blog/whatsapp-ai-chatbot), [LINE](/blog/line-ai-chatbot) and [QQ](/blog/qq-ai-chatbot).

## Cost and privacy

Mochi itself is free under the MIT license. You pay for model usage, and for hosting if you use a host. The models come from [Flatkey]({{flatkey}}), priced at least 20% below the model makers' official prices, with one key and one bill. Failed calls cost $0.

Translation adds model calls: the dashboard describes it as one model call per language per upload. Those calls are tracked as `translate` usage. Retrieval itself adds no model calls. The [AI chatbot pricing](/blog/ai-chatbot-pricing) post explains the bills and the daily token budget.

Memory, knowledge files and settings stay on your server, as the [AI chatbot with memory](/blog/ai-chatbot-with-memory) post explains. Replies still go through Flatkey, and so do translations, so the model provider sees the documents it translates and the messages it answers.

## FAQ

**Does a multilingual chatbot need a separate bot for each language?**
Not with Mochi. One bot replies in the language the person writes in when the persona language is `auto`. For documents, the translation setting adds copies in the other supported languages.

**Can an English knowledge base answer a Chinese question?**
It can miss the passage, because retrieval matches one language at a time. Turn on **Translate uploads into every language** and add the documents again so a Chinese copy is stored.

**Which languages does Mochi translate documents into?**
English, Simplified Chinese, Brazilian Portuguese and Japanese.

**Does turning on translation translate documents I already uploaded?**
No. Translation runs when a document is added. Add the documents again after turning it on, and remove outdated copies.

**Is Mochi limited to four languages for replies?**
The four languages are the dashboard, widget, built-in replies and document translations. Replies come from the chat model, which the persona tells to reply in the language the person writes in.

A multilingual chatbot is useful when the people who write to you do not all use the same language. Let the bot reply in each user's language, and if it answers from documents, make sure retrieval can find those documents in the languages people ask in. Test real questions in each language before you share the bot widely.

## Sources

- [Mochi README](https://github.com/AM-young-fun/Mochi-ai-chatbot/blob/main/README.md): languages, persona language, knowledge base search.
- [Mochi knowledge translation code](https://github.com/AM-young-fun/Mochi-ai-chatbot/blob/main/src/knowledge/translate.ts) and [server upload code](https://github.com/AM-young-fun/Mochi-ai-chatbot/blob/main/src/server/app.ts): upload-time translation into the other languages.
