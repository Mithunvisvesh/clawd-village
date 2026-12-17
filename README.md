# Clawd Village

> Fan project. Not affiliated with or endorsed by Anthropic. Clawd is Anthropic's character; the pixel drawing here is our own.

A cartoony isometric village that shows your Claude Code sessions live:

- Each **session** is a Clawd standing at its project's house, with a thought bubble saying what it's doing ("Editing server.js", "Running npm test").
- Each **subagent** is a smaller Clawd with a job accessory: `reviewer` has a magnifying glass, `Explore` a lantern, `general-purpose` a hard hat, `Plan` a scroll and `web-fetch` an antenna. Other types get a coloured cap.
- **States:** a hammer while editing, "zzz" when idle, and a red "!" when the session is waiting for you (a question or a plan to approve).
- **Districts:** Coding, Research and Content, laid out from a Villages-style workspace folder. Sessions anywhere else camp in the Outskirts.

## How it works

- It reads the transcripts Claude Code already writes in `~/.claude/projects`. Only new bytes are read each second.
- It uses **no hooks, no settings changes and no model calls**, so it costs zero tokens. Bubble text comes straight from the tool name and its input.
- The server listens on `127.0.0.1` only, checks the Host header and sends no CORS headers. Its only outside call is the optional usage poll described below.

## Plan limit bars (5-hour and weekly)

The top bar shows how much of your 5-hour and weekly limits you've used. The numbers come from Claude Code's own status-line data (`rate_limits`, Pro/Max/Ultra plans). `statusline.mjs` saves them to `~/.claude/clawd-village/usage.json` and prints a short status line such as `Opus · 5h 24% · week 41%`. To turn it on, add this to `~/.claude/settings.json` (use forward slashes):

```json
"statusLine": {
  "type": "command",
  "command": "node E:/Villages/coding-village/personal/clawd-village/statusline.mjs",
  "refreshInterval": 60
}
```

The percentages are account-wide, so they count terminal, desktop app, cloud and claude.ai chat use alike. The status line only refreshes them when a terminal session replies. To keep them fresh otherwise, the server also polls Anthropic's usage endpoint (`api.anthropic.com/api/oauth/usage`) every 2 minutes:

- It uses the login token Claude Code saves in `~/.claude/.credentials.json`, read fresh on each poll and sent only to `api.anthropic.com`. The token is never logged, stored or refreshed.
- The endpoint is **undocumented** and may change. If it fails, the bars keep the last good value and the status line still works.
- Set `CLAWD_VILLAGE_USAGE_API=0` to turn the poll off.

Whichever source is newer wins. Values older than 30 minutes are greyed out, and a window whose reset time has passed shows 0%.

## Run

Needs Node 20 or later. There are no dependencies.

```
npm start        # http://localhost:4321
npm test
```

Open `http://localhost:4321/?demo` to see made-up sessions with every helper type.

Settings (environment variables):

| Variable | Default |
|---|---|
| `CLAWD_VILLAGE_PORT` | `4321` |
| `VILLAGES_ROOT` | `E:\Villages` (expects `coding-village\<group>\<project>`, `research-village\<project>`, `content-village\<project>`) |
| `CLAUDE_CONFIG_DIR` | `~/.claude` |

## Limits

- Permission prompts aren't written to transcripts, so a session waiting on a permission prompt shows as "working" with its last action.
- The transcript format is internal to Claude Code and may change.

## Changing the look

All drawing lives in `public/art/`: `buildings.js` for houses, tents, trees and the town hall, and `clawd.js` for the mascot and accessories. Replace `clawd.js` to use a different mascot.

## Licence

MIT for the code. Clawd itself belongs to Anthropic.
