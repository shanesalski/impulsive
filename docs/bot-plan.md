# Impulsive Tech bot plan

Dec 29, 2026. A plan, not built yet. The bot's own files will live in a private folder, not in this repo.

## The short version

- **What:** a Hermes agent named `impulsive` that runs on the owner's home PC, alongside the other helper bots there.
- **Model:** a free local model on that PC. Its daily checks are plain scripts, and the model only wakes up when a script finds something.
- **Skills:** written in the open [Agent Skills](https://agentskills.io/home) format (a folder with a `SKILL.md`), so any tool that reads that format can use them.
- **Folders:** the [ICM Architect](https://github.com/RinDig/icm-architect) layout: a short `AGENTS.md` front door, rules in `_shared/`, one card per area in `map/`.
- **Keys:** read-only. The bot never sets prices, puts things live, touches payments, spends money or replies to customers. Those come to the owner as approve or deny cards.

## What already exists

| Thing | Where | What it means for the bot |
|---|---|---|
| Store and services site | impulsive.tech, a Cloudflare Worker with a D1 database (`site/`) | The bot checks it is up and reads it. It never deploys. |
| Back office | `/office.html` and the `/admin/*` routes | The bot reads the overview and asks the site for price suggestions. The site works out the suggestion and saves nothing. |
| Built-in suggestions | `site/src/manager.js`, on a Worker timer | The bot reads them and passes on only the ones that need the owner. |
| Tests | `site/test/`, run with `npm test` | No GitHub workflow yet, so the bot runs them on new changes. |

## What was compared

| Option | Fit |
|---|---|
| [Hermes Agent](https://hermes-agent.nousresearch.com/docs/llms.txt) | **Picked.** Already used on the home PC. Separate agents ([profiles](https://hermesagent.com/docs/user-guide/profiles)) each get their own model, keys, memory, [skills](https://hermesagent.com/docs/user-guide/features/skills) and [schedule](https://hermesagent.com/docs/user-guide/features/cron). Schedules can run a script with no model and stay silent when there's nothing to report. Works with local models. |
| [OpenClaw](https://agentic-ai.readthedocs.io/en/latest/AgentPlatforms/openclaw/) | **Skipped for now.** Hundreds of harmful skills were found in its public skill hub in 2026, and many exposed installs were reported. The useful part, the `SKILL.md` format, comes with Hermes anyway. |
| [OpenBot by CopilotKit](https://raw.githubusercontent.com/CopilotKit/OpenBot/HEAD/README.md) | **Maybe later**, only if the bot ever needs its own browser. It has an approvals queue and an audit trail. |
| [Agent Skills standard](https://agentskills.io/home) | **Used** for every skill, so skills aren't tied to one tool. |
| [ICM Architect](https://github.com/RinDig/icm-architect) | **Used** for the folder layout. |

## Folder layout (private)

```
impulsive-bot/
  AGENTS.md      front door: who the bot is, where to go, hard limits
  CLAUDE.md      one line: read AGENTS.md
  SOUL.md        one line for Hermes: read AGENTS.md
  CONTEXT.md     the daily loop: check, sort, card, log
  log.md         big decisions, newest first
  _shared/       limits, card format, where each fact comes from, key names (no values)
  map/           site, orders, requests, prices, code
  skills/        site-check, orders-and-requests, price-draft, run-tests, upkeep
  jobs/          the schedule
  runs/          one folder per day: report.md and check.md (pass or fail)
  _templates/    card and run report starters
  _tools/        link checker
```

Rules (`_shared/`, `map/`, `skills/`) stay apart from each day's output (`runs/`), as ICM asks.

## What the bot does

| When | Job | Uses the model? | The owner sees |
|---|---|---|---|
| Daily, 9 AM | Site check: home, store list, checkout and request pages answer | Only if something is down | A card, only when it's broken |
| Daily, 9 AM | New orders, paid orders not shipped, new requests, the site's own suggestions | Only if something is new | One card per item that needs them |
| An item or request has no price | Ask the site for a suggested price | Yes, to write the card | An approve or deny card |
| New change in this repo | Run the tests | No | A card only if they fail |
| Weekly | Tidy the log, write a status note, list open items | Briefly | Nothing unless something is stuck |

## What the bot may and may not do

**May:** read the site, read orders and requests, ask for price suggestions, run tests, write its own log and notes, make cards.

**May not:** set or change a price, put anything live, deploy, touch payments beyond reading, spend money, reply to customers, put anyone's name or address in cards, logs or notes, or install skills from public hubs.

## Before it runs

1. A small site change: a separate read-only key for the bot, because the main admin key can also change prices and put items live. Reviewed as a draft PR, and going live stays the owner's call.
2. Make the Hermes agent and its folder.
3. Run each daily job once with nothing to report (it must stay silent), then once against a fake broken page (it must make exactly one card).
4. Watch it for a week, then turn on price drafts.

## Log

- Dec 29, 2026: plan written and approved, handed to the owner's bot setup for building.
