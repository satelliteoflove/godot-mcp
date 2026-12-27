# Installation Guide

How to connect godot-mcp to your MCP client. If something refuses to connect after setup, see the [Troubleshooting Guide](docs/troubleshooting.md).

## Prerequisites

- **Node.js 20+** - the MCP server runs on Node
- **Godot 4.5+** - required for Logger class support
- **godot-mcp addon installed and enabled** in your Godot project (see [Quick Start](README.md#quick-start) step 2)

## Generic MCP Client

Any MCP client that supports stdio transport can use godot-mcp. The command and arguments are the same regardless of client:

- **Command:** `npx`
- **Args:** `["-y", "@satelliteoflove/godot-mcp"]`

If your client takes a single command string instead of command + args:

```
npx -y @satelliteoflove/godot-mcp
```

Use this as a starting point and adapt to your client's config format.

## Claude Desktop

Config file locations:
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`
- **Linux:** `~/.config/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "godot-mcp": {
      "command": "npx",
      "args": ["-y", "@satelliteoflove/godot-mcp"]
    }
  }
}
```

Restart Claude Desktop after saving.

## Claude Code

Add a `.mcp.json` file to your project root:

```json
{
  "mcpServers": {
    "godot-mcp": {
      "command": "npx",
      "args": ["-y", "@satelliteoflove/godot-mcp"]
    }
  }
}
```

Claude Code picks this up automatically when you open the project.

## VSCode with GitHub Copilot

Add to `.vscode/mcp.json` in your project:

```json
{
  "servers": {
    "godot-mcp": {
      "command": "npx",
      "args": ["-y", "@satelliteoflove/godot-mcp"]
    }
  }
}
```

Copilot Chat agent mode will detect the server when you open the workspace.

## GitHub Copilot CLI

Configure via the `gh` CLI:

```bash
gh copilot config set mcp-servers '{
  "godot-mcp": {
    "command": "npx",
    "args": ["-y", "@satelliteoflove/godot-mcp"]
  }
}'
```

Or add to your Copilot CLI settings file (`~/.config/github-copilot/mcp.json`):

```json
{
  "godot-mcp": {
    "command": "npx",
    "args": ["-y", "@satelliteoflove/godot-mcp"]
  }
}
```

## Configuration

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `GODOT_HOST` | `127.0.0.1` | WebSocket host for the Godot addon. Auto-detected in WSL. |
| `GODOT_PORT` | `6550` | WebSocket port for the Godot addon. |
| `GODOT_MCP_USAGE_LOG` | on | Local usage log: each tool call appends one JSON line to `~/.godot-mcp/usage.log`. See [Usage log](#usage-log) for exactly what's recorded. **Enabled by default** — set to `0` or `false` to disable. The log never leaves your machine. |
| `GODOT_MCP_USAGE_LOG_MAX_SIZE` | `10485760` (10MB) | Size in bytes at which `usage.log` is rotated. |
| `GODOT_MCP_VERBOSE` | off | Set to `1` to surface info/debug logs on stderr. Warnings and errors always print. |
| `GODOT_MCP_READ_ONLY` | off | Set to `1` to register only the 12 observation tools — the agent can look but not touch. Same as `--read-only`. |

One variable is read by the Godot addon rather than the server:

| Variable | Default | Description |
|----------|---------|-------------|
| `GODOT_MCP_DISABLE_SERVER` | off | Set to `1` in the Godot editor's environment to keep the addon from starting its WebSocket server. Meant for one-shot runs like `godot --headless --import` or `--export-release` in CI, which never serve a client and otherwise log an `Already in use` error when a normal editor already holds the port. |

Example with environment variables:

```bash
GODOT_HOST=192.168.1.100 GODOT_PORT=7000 npx -y @satelliteoflove/godot-mcp
```

### Usage log

The usage log is for answering questions like "which tools get used most" and "which ones fail more than they should." Each line records:

| Field | Meaning |
|-------|---------|
| `ts` | When the call finished (ISO 8601, UTC) |
| `mcp_version` | Server version |
| `tool`, `action` | Which tool and action were called |
| `success` | Whether the call succeeded |
| `duration_ms` | How long it took |
| `response_bytes` | Size of the response. Images count as their base64 size. |
| `error_type` | On failure only: `validation`, `connection`, `timeout`, `command`, or `error` |
| `error_code` | On failure only, when the addon supplied one: e.g. `NOT_RUNNING`, `TIMEOUT` |
| `image_count` | Only on calls that returned images: how many |
| `image_tokens_est` | Only on calls that returned images: their estimated context cost, using Claude's published vision formula (one token per 28×28 patch). Other models count differently, so treat it as a rough guide. |

It does not record tool arguments, error messages, file or node paths, or anything from your project. It's never sent anywhere. Apart from its connection to the Godot editor, the server's only network request is fetching Godot documentation for `godot_docs`.

### Read-only mode

Start the server with `--read-only` (or `GODOT_MCP_READ_ONLY=1`) to register only the 12 observation tools — no scene, node, animation, tilemap, or gridmap edits, no input injection, no running the game. Useful for agents that should inspect a project without being able to modify it:

```bash
npx -y @satelliteoflove/godot-mcp --read-only
```

## WSL Support

The MCP server has built-in support for Windows Subsystem for Linux (WSL2):

- **Auto-detection**: MCP server automatically detects WSL environment via environment variables and `/proc/version`
- **Host IP discovery**: Auto-discovers Windows host IP from WSL to connect to Godot running on Windows

**Security note:** the Godot addon binds to `127.0.0.1` by default.

In the Godot Editor bottom panel (**MCP**), you can configure what the addon listens on:
- **Bind mode: Localhost** (default) - `127.0.0.1`
- **Bind mode: WSL** - Windows `vEthernet (WSL)` IPv4 (required for Windows Godot + WSL2 server)
- **Bind mode: Custom** - bind to a specific IP
- **Port override** - change the listen port from `6550`

If you enable **Port override**, set `GODOT_PORT` on the server to match.

To choose the addon's port when you start the editor, without changing `project.godot`, set `GODOT_MCP_PORT` in the editor's environment or pass a `--mcp-port` user argument after `--`:

```bash
godot --editor --path my-project -- --mcp-port=6551
GODOT_MCP_PORT=6551 godot --editor --path my-project
```

The argument wins over the environment variable, and both win over **Port override**. The panel still shows the saved setting; the status line and the editor log show the port in use. Set `GODOT_PORT` on the server to match. From WSL, a Windows editor sees a Linux environment variable only when `WSLENV` lists it (`WSLENV=GODOT_MCP_PORT`).

## Don't see your client?

We only list configs that someone has actually tested. If you've got godot-mcp working with a client not listed here, open a [PR](https://github.com/satelliteoflove/godot-mcp/pulls) or [issue](https://github.com/satelliteoflove/godot-mcp/issues) with your verified setup instructions and we'll add it.
