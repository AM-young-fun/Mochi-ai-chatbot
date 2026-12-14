# MCP for Codex and Claude Code

Mochi can act as a remote MCP server, so an agent can list your bots, read what
was said in a chat, and post a message as a bot.

## Turn it on

Set one variable on the Mochi service and redeploy:

```
MOCHI_MCP_TOKEN=some-long-random-string
```

The endpoint is `POST /mcp` on the same host as the dashboard
(`https://your-host/mcp`). Requests need `Authorization: Bearer <token>`;
without `MOCHI_MCP_TOKEN` the endpoint answers 503.

## Codex

Add a server to `~/.codex/config.toml`:

```toml
[mcp_servers.mochi]
url = "https://your-host/mcp"
bearer_token_env_var = "MOCHI_MCP_TOKEN"
```

Export the same token in your shell (`export MOCHI_MCP_TOKEN=...`), restart
Codex, and `/mcp` shows `mochi` with its tools. A project can override the URL
in `.codex/config.toml`.

## Claude Code

```bash
claude mcp add --transport http mochi https://your-host/mcp \
  --header "Authorization: Bearer $MOCHI_MCP_TOKEN"
```

## Tools

| Tool | What it does |
| --- | --- |
| `list_bots` | The bots and the channels each is connected to |
| `list_chats` | Chats a bot has seen, with last activity |
| `read_messages` | Recent messages of a chat, with who said what |
| `send_message` | Post a text message as the bot (`user_id` for a DM) |

Every call is scoped by the token: one token sees every bot in that Mochi
instance. Use a separate instance or revoke the variable if you share it.
