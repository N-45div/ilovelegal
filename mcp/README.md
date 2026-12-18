# ilovelegal MCP server

Gives a coding agent (Claude Code, Grok Build, any MCP client) five tools backed by ilovelegal.dev's public API.
No keys needed: SubQ Savant and the Monid tools run on the site.

| Tool | What it does |
|---|---|
| `list_articles` | articles (France) or sections (US) with a dated history, their versions and dates |
| `ask_law_as_of` | a question about the law on a date: `verified` or `flagged`, with the version in force and its text |
| `what_changed` | every change to one article between two dates, each quote checked word for word |
| `audit_sunsets` | the saved whole-corpus audit of US rules written to run out, each quote checked |
| `ask_live_country` | any other country, live: official source found and fetched through Monid, read whole by Savant, quote checked |

```bash
cd mcp && npm install
claude mcp add ilovelegal -- npx tsx "$PWD/server.ts"
```

In Grok Build (formerly Cursor), add this to `~/.cursor/mcp.json`; the file kept its old name:

```json
{
  "mcpServers": {
    "ilovelegal": { "command": "npx", "args": ["tsx", "/path/to/ilovelegal/mcp/server.ts"] }
  }
}
```

Set `ILOVELEGAL_URL=http://localhost:3000` to use a local `npm run dev` instead of the site. Answers are
AI-generated and checked in code against the official text; they are not legal or tax advice.
