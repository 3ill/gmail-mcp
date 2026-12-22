# Gmail MCP

![Status: Development](https://img.shields.io/badge/status-development-blue)
![Protocol: MCP](https://img.shields.io/badge/protocol-MCP-blue)
![Runtime: Node.js](https://img.shields.io/badge/runtime-Node.js-green)

A local [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server that lets compatible AI clients read, search, list, delete, draft, and send email through your Google account.

## Labels

| Label | Meaning |
| --- | --- |
| **Local** | Runs on your computer over MCP stdio. No hosted service is involved. |
| **Google OAuth** | Requires a Google OAuth client and a one-time browser authorization. |
| **Send enabled** | Provides a tool that sends email. The client is instructed to send only after you explicitly confirm the recipient, subject, and message. |
| **Draft enabled** | Provides a tool that saves a draft without sending it. |
| **Mail access** | Reads and searches messages and can move confirmed messages to Trash. |

## Features

- **`create_draft`** — creates a plain-text Gmail draft, optionally with file attachments.
- **`send_email`** — sends a plain-text email using the connected Gmail account, optionally with file attachments.
- **`list_emails`** — lists recent messages with sender, subject, date, snippet, and ID.
- **`search_emails`** — searches using Gmail search syntax.
- **`read_email`** — reads a message by ID, including its plain-text body.
- **`delete_email`** — moves a message to Trash after the user confirms the message.
- Uses Gmail's `gmail.modify`, `gmail.compose`, and `gmail.send` OAuth scopes.
- Communicates with AI clients over stdio; credentials stay on your computer.

## Requirements

- Node.js 20 or newer and npm.
- A Google account with Gmail.
- An OAuth client in a Google Cloud project where the Gmail API is enabled.
- An MCP-compatible client: Codex, Claude Code, Google Antigravity, Pi, or Hermes Agent.

## Setup

### 1. Install dependencies

From the repository directory:

```bash
npm install
```

### 2. Create Google OAuth credentials

1. In the [Google Cloud Console](https://console.cloud.google.com/), create or select a project and enable the **Gmail API**.
2. Configure the OAuth consent screen. If the app is in testing mode, add your Google account as a test user.
3. Create an OAuth client ID. A **Desktop app** client is recommended.
4. Download its JSON file and save it in this repository as `credentials.json`.

The authentication script uses `http://localhost:3000/oauth2callback` as its redirect URI. For a **Web application** OAuth client, add that exact URI to the client's authorized redirect URIs. Desktop clients handle the local redirect through Google's installed-app flow.

### 3. Authorize Gmail

Run:

```bash
npm run auth
```

Open the printed URL, sign in to Google, and grant the requested Gmail permissions. The callback writes `token.json` in the repository. Keep both `credentials.json` and `token.json` private; they are ignored by Git.

### 4. Get the absolute repository path

Each client configuration below uses `/ABSOLUTE/PATH/TO/gmail-mcp` as a placeholder. Replace it with this repository's full path. You can get it by running `pwd` in the repository.

The examples launch the local `tsx` executable directly with Node. This avoids npm's startup output on the stdio stream used by MCP.

## Connect an MCP client

Use the configuration for your client, then restart or reload that client so it starts the server.

### Codex

Add this to `~/.codex/config.toml` (or a trusted project's `.codex/config.toml`):

```toml
[mcp_servers.gmail]
command = "node"
args = [
  "/ABSOLUTE/PATH/TO/gmail-mcp/node_modules/tsx/dist/cli.mjs",
  "/ABSOLUTE/PATH/TO/gmail-mcp/src/server.ts"
]
```

Restart Codex. In the CLI, use `/mcp` to inspect the connected server and its tools.

### Claude Code

From the repository directory, register the server for this project:

```bash
claude mcp add --transport stdio --scope project gmail -- node \
  "$(pwd)/node_modules/tsx/dist/cli.mjs" \
  "$(pwd)/src/server.ts"
```

This writes a project-scoped entry to `.mcp.json`. Start or restart Claude Code in this project and use `/mcp` to check the connection.

Alternatively, add the following to `.mcp.json` in the repository root, replacing the example paths:

```json
{
  "mcpServers": {
    "gmail": {
      "type": "stdio",
      "command": "node",
      "args": [
        "/ABSOLUTE/PATH/TO/gmail-mcp/node_modules/tsx/dist/cli.mjs",
        "/ABSOLUTE/PATH/TO/gmail-mcp/src/server.ts"
      ]
    }
  }
}
```

### Google Antigravity

Open **MCP Servers** in Antigravity and choose **Manage MCP Servers** → **View raw config**. Add this server inside the `mcpServers` object in `mcp_config.json`:

```json
{
  "mcpServers": {
    "gmail": {
      "command": "node",
      "args": [
        "/ABSOLUTE/PATH/TO/gmail-mcp/node_modules/tsx/dist/cli.mjs",
        "/ABSOLUTE/PATH/TO/gmail-mcp/src/server.ts"
      ]
    }
  }
}
```

If `mcpServers` already exists, add only the `"gmail"` entry inside it. Save the config and restart or reload the MCP server from Antigravity. The global config is typically `~/.gemini/config/mcp_config.json`.

### Pi

From the repository directory, add a project-local server:

```bash
pi mcp add --local gmail -- node \
  "$(pwd)/node_modules/tsx/dist/cli.mjs" \
  "$(pwd)/src/server.ts"
```

Run `pi mcp list` to check the connection, then start Pi. The project config is stored at `.pi/mcp.json`. Use `/mcp` or `/reload` in a running session after changing MCP settings.

### Hermes Agent

Add this entry under `mcp_servers` in `~/.hermes/config.yaml`, replacing the example paths:

```yaml
mcp_servers:
  gmail:
    command: "node"
    args:
      - "/ABSOLUTE/PATH/TO/gmail-mcp/node_modules/tsx/dist/cli.mjs"
      - "/ABSOLUTE/PATH/TO/gmail-mcp/src/server.ts"
```

If the file already has an `mcp_servers` section, add only the `gmail` entry beneath it. Restart Hermes Agent, or run `/reload mcp` in the active session.

## Using the tools

Once connected, ask your AI client to create a draft or send a message. For example:

- “Create a Gmail draft to alex@example.com with subject `Project update` and a short status summary.”
- “Send an email to alex@example.com with subject `Meeting time` and this message: `Can we meet at 2 PM tomorrow?`”
- “Send an email to alex@example.com with subject `Invoice` and attach `/home/me/invoice.pdf`.”

`send_email` requires explicit user confirmation of the recipient, subject, and message before sending. `delete_email` requires explicit confirmation of the message to delete and moves it to Trash. Use `create_draft` when you want to review or edit a message in Gmail first. The new read tools require Gmail authorization again: run `npm run auth` and grant the updated permissions.

Both tools accept an optional `attachments` array. Each item has a `path` (absolute or relative to the server's working directory), and may include a `filename` and `contentType`. For example: `[{"path":"/home/me/report.pdf"}]`. The file is read from the machine running this MCP server; only attach files the user intended to share.

## Troubleshooting

- **Missing credentials:** Confirm `credentials.json` and `token.json` are in the repository root. If authorization is incomplete or revoked, run `npm run auth` again.
- **OAuth redirect error:** For a Web application OAuth client, ensure `http://localhost:3000/oauth2callback` is listed exactly as an authorized redirect URI. Ensure port 3000 is available during authorization.
- **Server fails to start:** Check that dependencies are installed with `npm install`, and that the absolute paths in the client config point to this checkout.
- **Tools don't appear:** Restart the client or reload its MCP servers, then inspect its MCP status/logs. Keep server stdout reserved for MCP protocol messages; this server logs startup errors to stderr.
- **Gmail API permission error:** Confirm Gmail API is enabled and that the Google account completed OAuth with the requested permissions. Re-run `npm run auth` if needed.

## Security

- Never commit, publish, or share `credentials.json` or `token.json`.
- The server can send email through the authorized Gmail account. Only connect it to clients and machines you trust.
- OAuth access includes reading, modifying (including moving messages to Trash), sending, and composing email through the scopes requested by this project.
- Revoke the app's access from your Google Account security settings if you no longer want this server authorized.

## Development

```bash
npm run dev
```

This starts the MCP server on stdio for local development. The repository currently has no automated test suite configured.

## Client documentation

- [Codex MCP setup](https://developers.openai.com/codex/mcp)
- [Claude Code MCP setup](https://code.claude.com/docs/en/mcp)
- [Google Antigravity MCP setup](https://antigravity.google/docs/mcp/)
- [Pi MCP setup](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/mcp.md)
- [Hermes Agent MCP setup](https://hermesagent.com/docs/user-guide/features/mcp)
