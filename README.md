# Clawd Village

> Fan project. Not affiliated with or endorsed by Anthropic. Clawd is Anthropic's character; the pixel drawing here is our own.

A cartoony isometric village that shows your Claude Code sessions live:

![Clawd Village in demo mode: Clawds at their project houses with thought bubbles, helpers in job outfits, the You villager, and the 5-hour and weekly limit bars](docs/screenshot.png)

*Demo mode (`?demo`) with made-up projects.*

- Each **session** is a Clawd standing at its project's house, with a thought bubble saying what it's doing ("Editing server.js", "Running npm test").
- Each **subagent** is a smaller Clawd dressed for its job: `reviewer` is a detective (fedora, magnifying glass), `Explore` an explorer (sun helmet, lantern), `general-purpose` a builder (hi-vis vest, hard hat), `Plan` an architect (suit, glasses, blueprint), `web-fetch` a courier (postal cap, satchel) and `claude-code-guide` a tour guide. Other types wear a uniform in a colour of their own. A legend shows the outfits on screen.
- **You** are the villager in the red cap, standing beside the session you last typed into. You walk over when you switch projects and rest on the Town Hall bench when you've been away for 20 minutes. If your last prompt says you're leaving ("I'm going to sleep", "I won't be around, carry on without me"), you go inside the Town Hall until you type again. That check is plain text matching on your own words, and deliberately strict: questions, "if …", examples, quotes and pasted text don't count. A red dotted trail leads to any session waiting for you, and **Find me** jumps to you.
- **Limit bars** at the top show your 5-hour and weekly plan usage, with their reset times.
- **Limit forecast:** a striped stretch on each bar shows where it will be at reset at your current pace, and an amber ⚠ means you're on course to run out first. Hover for "At this pace you'll run out around 2:40 AM". The 5-hour pace is from the last hour; the weekly one is the average since the week started.
- **Limit hit:** when a limit runs out, every Clawd keels over as a little skeleton, a ghost drifts up, and a tombstone by the Town Hall says when they're back. You pay your respects at the tombstone, then wait on the bench. They pop back to life, with sparkles, when the window resets.
- **Village board:** a banner by the Town Hall spells out both limits ("5h 62% · runs out ~1:54 AM") and which project used the most of your 5 hours.
- **Celebration:** confetti and a little hop when a session finishes a turn it worked on for at least a minute.
- **Day and night:** the village follows your clock: a warm glow at dusk and dawn, and at night dark blue with stars and lit windows (brighter where a session is working).
- **Where your 5 hours / your week went:** click the 5h or Week bar to see which projects used that window, ranked with bars; busy houses also show their share on their label ("nextclass · 42%"). It's an estimate from the token counts in your Claude Code transcripts, weighted roughly like API prices (cache reads count less, output more, Sonnet and Haiku less than Opus). It covers Claude Code on this PC only: claude.ai chat and cloud sessions also use your limit but aren't counted.
- **Waiting alert:** turn on the 🔔 button to get a soft chime and a desktop notification when a Clawd starts waiting for you. Click the notification to jump to that Clawd. The tab title also shows how many are waiting, e.g. "(1) Clawd Village". It's off until you click the bell, since browsers only allow sound and notifications after a click, and it stays in your browser.
- **States:** a hammer while editing, "zzz" when idle, and a red "!" when the session is waiting for you (a question or a plan to approve).
- **Maybe stuck on a permission prompt:** an orange "?" and "Needs your OK?" when a tool call has gone quiet for longer than that tool normally takes (30 s for quick tools like Edit, 90 s for commands, 5 minutes for ones that look long like installs, builds and test runs; in auto mode only quick tools, after 60 s; never in bypass mode). Claude Code doesn't write permission prompts to its transcripts, so this is a guess: a slow command can trip it. It counts as waiting, so the alert and trails work for it too. After 10 minutes it stops guessing, so a session closed mid-step goes idle.
- **Remembers your view:** the page comes back where you left it, zoomed in or out. **Fit** shows the whole village again.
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

Open `http://localhost:4321/?demo` to see made-up sessions with every helper type, a waiting question, a guessed permission prompt and a celebration. Add `&dead=5h` (or `&dead=week`) and the limit runs out 5 seconds after the page loads, `&away` to see you wait inside the Town Hall, and `&hour=22` (any hour) to see the village at that time of day.

### One-click start (Windows)

Run this once to put a **Clawd Village** shortcut on your desktop:

```
npm run shortcut
```

Double-click it. If the village is already running it just opens the page. Otherwise it starts the server in a minimized window called "clawd-village server", waits for it, and opens your browser. Close that window to stop the server. You can also double-click `start-village.cmd` in this folder, or run `npm run open` (which also works on macOS and Linux, where the server runs in the background and logs to your temp folder). To remove the shortcut, delete it; nothing else is installed.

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
