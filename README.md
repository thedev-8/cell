# cell — isolated environments for AI agent CLIs

Like Python venvs, but for AI runtimes. Each agent gets its own config,
API key, model, memory and persona — scoped to the project you run it in.
Nothing leaks between agents, and nothing touches your global setup.

A self-hosted, fully-auditable alternative to [helo](https://github.com/ryha0008-boop/helo-win).

## Why this exists (and why it's different from helo)

| | helo | cell |
|---|---|---|
| Code | Compiled Rust binary | **One Python file, stdlib only** — read it all, edit it, no build step |
| Adding a runtime | Edit source in ~12 places, rebuild | `cell runtime add` — **runtimes are data, not code** |
| Adding an LLM subscription | Hardcoded provider list | `cell provider add` — **any Anthropic-compatible endpoint**, 11 presets built in |
| Model | Stored, never applied | Applied: seeded into `settings.json` (claude) or passed as a flag (kimi, custom) |
| Bad runtime/provider name | Accepted silently, fails at `run` | **Fails at `add` time** with the list of valid names |
| Before launch | Nothing | `cell show` — **dry-run: files, env, command, secrets masked** |
| Secrets | Written into the project's `settings.json` | **Only in the process env at launch**; never inside the project |
| Git | Env dirs get committed (they hold your logins) | Added to `.git/info/exclude` automatically, from any subfolder or worktree; `doctor` flags leaks |
| Health check | — | `cell doctor` |
| Voice input & read-aloud | — | `cell voice`: speak prompts, transcribe voice notes, or read the latest answer aloud (`Ctrl+Alt+S` hotkey, Edge neural EN/LT + offline fallback) |
| Using the desktop | — | `cell arm`: the agent takes a screenshot, clicks, types and opens apps on your desktop (Linux X11, macOS, Windows); nothing to install |
| MCP servers | — | `cell mcp`: one list for every agent, written into each claude env and into antigravity; servers you added yourself stay |
| What did it cost | — | `cell usage`: real token counts from the session logs per blueprint, model and day, their value at API list prices, live quota |
| Out of quota | — | `--fallback NAME`: a one-shot run retries on another blueprint by itself; a chat offers to carry on there (`cell switch`) |
| A page instead of commands | — | `cell ui`: a dashboard on 127.0.0.1, opened by a link that holds a key; API keys never reach the page |
| Migrate from helo | — | `cell import` reads your helo config and `.helo.toml` instances |
| Your projects' API keys | — | `cell vault`: every key stored once as `provider/api`; `use` writes a project's `.env` and git-ignores it |
| Find an old conversation | — | `cell sessions --find WORDS`: full-text search over every project's sessions; a `/recall` skill lets the agent look things up itself |
| Undo a change to your setup | — | `cell history` / `cell undo`: learned rules and edits to guides, tools and seed files are recorded privately; keys never are |
| Built-in beginner guide | — | `cell howto` (`cell /howto`, `cell guide`, plus `/howto` inside chats): plain-English walkthrough of every feature and best practices |
| Update notifications | — | `cell update`: checks GitHub silently in the background, tells you what's new, lets you update in one key or skip until the next version |

## Install

```bash
curl -fsSL https://raw.githubusercontent.com/thedev-8/cell/main/cell -o ~/bin/cell   # or ~/.local/bin — anywhere in PATH
chmod +x ~/bin/cell
cell init
```

Or clone this repo and copy the single `cell` file. Update later with `cell update`.

macOS: the same three lines. Windows, in PowerShell (one line; it puts `cell`
and a small `cell.cmd` launcher into `%USERPROFILE%\bin` and adds that folder
to your PATH):

```powershell
$d="$HOME\bin"; mkdir $d -Force >$null; iwr https://raw.githubusercontent.com/thedev-8/cell/main/cell -OutFile "$d\cell"; Set-Content "$d\cell.cmd" '@py -3 "%~dp0cell" %*' -Encoding ascii; $p=[Environment]::GetEnvironmentVariable('Path','User'); if(";$p;" -notlike "*;$d;*"){[Environment]::SetEnvironmentVariable('Path',"$p;$d",'User')}; "cell is in $d. Open a new terminal and run: cell init"
```

Requires Python 3.11+ (for `tomllib`; on Windows the python.org installer,
which brings the `py` launcher). No other dependencies, ever.

## Quick start

```bash
# Claude Max subscription (no key: Claude Code signs you in once per env)
cell add max --runtime claude --provider anthropic --model opus --login

# Z.ai GLM subscription, same Claude Code runtime
cell add glm --runtime claude --provider zai --model glm-5.3
cell keys set zai                       # prompts for the key, hidden

# Kimi Code subscription inside the kimi runtime
cell add kimicode --runtime kimi --provider kimi --model kimi-code/k3 --login

# Google Antigravity CLI (agy) with a Google AI subscription
cell add agy --runtime antigravity --login

# OpenAI Codex, Google Gemini CLI, opencode: built in as well
cell add cx --runtime codex --login       # ChatGPT login (or: cell keys set openai)
cell add gem --runtime gemini --login     # Google login (or: cell keys set google)
cell add oc --runtime opencode --login

cd my-project
cell show glm                           # dry-run: what will happen, secrets masked
cell run glm                            # creates ./.claude-env-glm/, launches Claude Code on GLM
cell max                                # short for: cell run max
cell max -p "explain this codebase"
cell max -c                             # continue the last session
cell max -r                             # pick a session to resume
cell sessions                           # every session in this folder, with titles; type a number to open
cell                                    # interactive menu
```

Missing flags have sensible defaults: `cell add glm --provider zai` picks the
claude runtime and the provider's default model, and says so. In a terminal,
`cell add NAME` asks for each field and re-asks on a typo.

## Sessions

```bash
cell sessions                 # sessions started in this folder, newest first
cell sessions max -n 30       # one blueprint, more history
cell sessions --all           # include sessions started in other folders
cell max -r 3f2a9c1e          # open one: the 8-character id from the list is enough
cell max -r                   # or the runtime's own picker
cell max -c                   # or simply the latest
```

```
max (claude)
    1  2026-10-27 03:44  3f2a9c1e  Fix login redirect loop
    2  2026-10-24 09:16  b71d04aa  parser-refactor
kimicode (kimi)
    3  2026-09-23 23:10  5c8e2d90  add tests for the csv importer

open one:  cell max -r 3f2a9c1e      latest:  cell max -c
open # (Enter = quit):
```

Titles come from the runtime itself: your own `/rename` title first, then
Claude Code's generated title (kimi: its session title), then the last prompt.
In a terminal, type a number and that session opens in the right runtime
with the right env dir. A short id works everywhere `-r` does, and
`cell run -r ID` without a name finds the blueprint that owns the session.

### Find an old conversation

```bash
cell sessions --find login redirect loop       # every project; sessions holding all the words first
cell sessions max --find '"exact phrase"'      # one blueprint, a phrase
cell sessions --read 3f2a9c1e --find redirect  # that session's conversation, around the matches
```

```
2 sessions mention all of: login redirect loop
    1  2026-10-27 03:44  ~/work/webapp  max  3f2a9c1e  Fix login redirect loop  (4 matches)
         … the [redirect] goes back to /[login] because the cookie …
open #1:  cd ~/work/webapp && cell max -r 3f2a9c1e      read it here:  cell sessions --read 3f2a9c1e …
```

cell finds every claude env dir under your home folder and indexes what you
and the agent wrote into a private SQLite full-text index,
`~/.cache/cell/sessions.db` (owner-only). Tool output and compaction summaries
are left out (that is where file dumps and keys end up), and key-looking text
in what is kept (a pasted bot token, `API_KEY=…`, a private key) is blanked. The first search reads all logs once (seconds); after that each
search reads only what was added. Every claude env also gets a `/recall`
skill, so the agent can run the same search when you say "like last time"
instead of asking you to repeat yourself. To keep the skill out of new envs,
delete `~/.config/cell/seed/claude/skills/recall/SKILL.md` (keep the empty folder).

## Any LLM subscription

A *provider* is an LLM subscription or API account. Built in, with the
endpoints taken from each vendor's own Claude Code guide:

| provider | works with claude runtime via | key env |
|---|---|---|
| `anthropic` | first-party (login or `ANTHROPIC_API_KEY`) | `ANTHROPIC_API_KEY` |
| `zai` | `https://api.z.ai/api/anthropic` | `ZAI_API_KEY` |
| `moonshot` | `https://api.moonshot.ai/anthropic` | `MOONSHOT_API_KEY` |
| `deepseek` | `https://api.deepseek.com/anthropic` | `DEEPSEEK_API_KEY` |
| `minimax` | `https://api.minimax.io/anthropic` | `MINIMAX_API_KEY` |
| `openrouter` | `https://openrouter.ai/api` | `OPENROUTER_API_KEY` |
| `qwen` | `https://coding-intl.dashscope.aliyuncs.com/apps/anthropic` | `DASHSCOPE_API_KEY` |
| `ollama` | `http://localhost:11434` (no key) | — |
| `strata` | `http://localhost:18500` (local Strata server, auto context, telemetry off) | `STRATA_API_KEY` |
| `kimi` | — (login inside the `kimi` runtime) | — |
| `google` | — (login inside the `antigravity` or `gemini` runtime, or a Gemini API key there) | `GEMINI_API_KEY` |
| `openai` | — (the `codex` runtime: ChatGPT login or key; also `kimi`, or a proxy) | `OPENAI_API_KEY` |

Anything else is one command:

```bash
cell provider add myproxy --base-url http://localhost:4000 --key-env MYPROXY_KEY \
    --tier haiku=small-model --env API_TIMEOUT_MS=600000
cell add fast --runtime claude --provider myproxy --model big-model
```

`cell provider list` shows every provider, its endpoint, whether a key is
stored and which blueprints use it. `cell provider show zai` prints the
exact table; `cell provider add zai --force --tier haiku=glm-5.3-flash`
overrides a single field of a built-in.

What the claude runtime gets for a third-party provider:

- `settings.json` → `env`: `ANTHROPIC_BASE_URL`, `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU,FABLE}_MODEL`
  (your model, or the provider's `tiers`), plus any provider `env` extras.
  Non-secret, visible, auditable.
- process env at launch: `ANTHROPIC_AUTH_TOKEN` (or `ANTHROPIC_API_KEY` for
  `--auth api-key` providers). Never written inside the project.
- any ambient `ANTHROPIC_API_KEY` / `ANTHROPIC_BASE_URL` in your shell is
  removed from the child so it can't misroute or mis-bill the session.

For the kimi runtime, providers with a `kimi_catalog` id are registered with
`kimi provider catalog add` the first time you run the blueprint.

## Commands

```
cell                        interactive menu: run, resume, continue, sessions, show, add, edit, delete
cell init                   first-time setup
cell add <n> [--runtime R] [--provider P] [--model M] [--login | --api-key K | --api-key-env VAR]
                            [--persona T|FILE] [--permissions bypass|accept-edits|plan|auto|default]
                            [--fallback NAME]   (missing flags are asked for in a terminal, or defaulted)
cell edit <n> [same flags; '' clears] [--no-hooks [EVENT...]] [--hooks [EVENT...]]
                            (no flags: shows the blueprint and what you can change)
cell list | ls
cell remove | rm <n>
cell <n> [run options]      short for: cell run <n>
cell run [n] [-r [ID] | -c] [-p prompt] [--voice] [--model M] [--api-key K] [--fallback NAME] [-- extra args]
                            no name: the blueprint with an env dir here, else asks
cell switch <n> [--from NAME] [--show]
                            carry on here with another blueprint: it gets the end of the last conversation
cell mcp [add|enable|disable|remove|sync]   MCP servers for every agent, kept in one list
cell usage [--days N] [--json]       tokens and sessions really used, their API value, live quota
cell ui [--port 4420] [--no-open]    the dashboard in your browser (this machine only)
cell show [n] [...]         dry-run of `run`: files, env, command, secrets masked
cell status                 config path, runtimes, instances here
cell doctor                 health check: config, runtimes, keys, instances, git
cell howto [topic]          plain-English guide to every feature & best practices (aliases: /howto, guide; also /howto in chat)
cell update [--check|--off|--on|-y]
                            check for a newer cell version & update in place (automatic background notice every 12h)
cell keys [set|list|remove]          global keys, one per provider (set prompts if no key given)
cell key <n> [key]                   per-blueprint key
cell provider [list|add|show|remove]
cell runtime [list|add|install|remove]
cell hooks [list|set|remove|import]
cell templates [list|show]           personas: coding, assistant, devops + ~/.config/cell/templates/*.md
cell voice [speak|stop|hotkey|listen|transcribe|setup]
                                     read answers aloud (with global hotkey), speak prompts, transcribe voice notes
cell task [show|set|add|done|clear]  live folder task board (.cell-task.md, git-excluded), re-injected on start/clear/compact
cell loop [n] [GOAL...] [-n N]       run 1 unchecked .cell-task.md step per fresh 0%-context round until done
cell harness [list|show|check]       per-blueprint model harnesses (e.g. --harness local for qwen/Strata; default stays untouched)
cell arm [web|do|tree|look|click|move|drag|scroll|type|key|find|windows|focus|close|open|wait|on|off|log|setup]
                                     the agent's eyes and hands on the desktop and browser (cell arm ACTION -h)
cell sessions [n] [--all] [-n N]     sessions in this folder with titles; type a number to open
cell sessions [n] --find WORDS       search what was said in the sessions of every project
cell sessions --read ID [--find W]   print one session's conversation (only around the matches)
cell plugins [add|remove NAME…]     Claude Code plugins every claude env installs on its next run
cell learn [on|off|now|add RULE|remove N|move N [global|DIR]|merge|log]  self-improving instructions
cell history [N]                     every change to ~/.config/cell; N shows one in full
cell undo [N] [-y]                   take back change N (default: the newest); redo = undo the undo
cell vault [add|use|copy|show|remove|import]   every API key you use, in one owner-only file
cell clean [n] [-y] [--global RUNTIME]
cell import [dir] [--config helo.toml] [--recursive] [--force] [--dry-run]
```

`keys`, `provider`, `runtime`, `hooks`, `templates` and `vault` list by default;
`cell voice` alone shows the voice setup, `cell arm` alone the arm's. A
mistyped name gets a "did you mean" with the valid choices.

## Built-in CLIs

| runtime | CLI | its home | sign-in |
|---|---|---|---|
| `claude` | Claude Code | private per env dir (`CLAUDE_CONFIG_DIR`) | subscription login, or any provider key |
| `codex` | OpenAI Codex | private per env dir (`CODEX_HOME`) | ChatGPT login, or an OpenAI key |
| `gemini` | Google Gemini CLI | private per env dir (`GEMINI_CLI_HOME`) | Google login, or a Gemini key |
| `kimi` | Kimi Code | private per env dir (`KIMI_CODE_HOME`) | Kimi login, or a catalog key |
| `antigravity` | Google Antigravity (`agy`) | one home for every project | Google login, or a Gemini key |
| `opencode` | opencode | one home for every project | its own (`opencode auth`) |

`cell runtime install NAME` runs the vendor's installer after showing it.
codex, gemini, antigravity and opencode use the model you pick inside them
unless the blueprint names one. Each CLI gets the flags it really takes: a
one-shot prompt is `claude -p`, `codex exec`, `opencode run`; "continue" is
`--continue`, `codex resume --last`, `gemini --resume latest`. A CLI with one
shared home (antigravity, opencode) cannot be isolated per project: cell
launches it and says so in `cell show`. opencode reads its rules from the
project's own `AGENTS.md`, so a blueprint persona is not applied to it.

## MCP servers

One list for all your agents, in your config (`[mcp.NAME]`):

```bash
cell mcp add files npx -y @modelcontextprotocol/server-filesystem ~/work
cell mcp add github --env GITHUB_TOKEN=… npx -y @modelcontextprotocol/server-github
cell mcp add docs https://example.com/mcp --header "Authorization=Bearer …"
cell mcp                      # the list; secret values are always masked
cell mcp disable github       # keep it, give it to no agent      (enable: back on)
cell mcp remove github
cell mcp sync                 # update every env dir on this machine right now
```

The servers that are on are written where each CLI reads them, every time
`cell run` starts an agent:

- **claude**: `mcpServers` in the env dir's `.claude.json`. cell changes and
  removes only the names it wrote itself (kept in the env's `.cell.toml`). A
  server you added inside Claude Code stays exactly as it is, also when it
  has the same name as one of cell's: cell then says so and leaves yours.
- **antigravity**: `mcp_config.json` in cell's own plugin
  (`~/.gemini/config/plugins/cell/`), in the plugin's form: `command`, `args`
  and `env` for a local server, `url` and `headers` for a streamable-HTTP one.

Values of `--env` and `--header` live in the owner-only config and in those
two owner-only files, nowhere else.

## Usage and quota

```bash
cell usage                    # the last 7 days
cell usage --days 30 --json
```

Token counts come from the session logs Claude Code keeps in every env dir:
each answer once (an answer is logged several times, and again in a resumed
session), with input, output, cache-read and cache-write tokens, per
blueprint, per model and per day. Sub-agents count towards their session.

"API value" prices those tokens at the public API list prices, in USD: what
the same work would cost on the API. It is an estimate of value, not a bill;
a subscription is charged differently, and Claude Code's small background
calls are not in the logs. A model cell has no list price for is counted in
tokens and left out of the value, with a `+` on the total: nothing is
guessed. Add a price yourself:

```toml
[usage.prices."glm-5.3"]
input = 0.6          # USD per million tokens
output = 2.2         # cache_read and cache_write default to the input price
```

When `agy` is installed, its live quota (`agy usage`) is shown underneath.

## Rate-limit fallback

```bash
cell edit max --fallback glm          # glm takes over when max runs out
cell max -p "summarise this repo"     # one-shot: retried on glm by itself
cell max -p "…" --fallback ''         # not this time
cell switch glm                       # hand a chat over yourself; --show prints the handover
```

- **One-shot (`-p`)**: the run's stdout is held back until it ends. If it
  exits non-zero and what it printed is a rate-limit, quota or 429 error, the
  same prompt (and the same piped input) goes to the fallback, then to that
  one's fallback. stdout gets only the answer that worked; what failed is on
  stderr. Any other failure is passed through untouched.
- **A chat**: with a fallback set, cell stays behind the session (claude
  runtime). When its log ends on a rate-limit error, cell asks whether to
  carry on with the fallback, which then opens with the end of the
  conversation: your requests and the agent's answers, key-looking text
  blanked, tool output left out. `cell switch NAME` does the same any time,
  from a claude or an antigravity conversation.

## Dashboard

```bash
cell ui                       # serves on 127.0.0.1:4420 and opens your browser
cell ui --no-open --port 4421
```

Six pages over the same functions the commands use: overview (status,
doctor, update check), blueprints (list, add, edit, delete, dry-run plan),
MCP servers (add, switch on and off, remove, sync), usage and quota,
sessions (Claude sessions by full text, Antigravity conversations by title,
folder and id, each with the command that opens it), and tools: the desktop
arm (on/off, whether it can reach a desktop, what it did lately), the key
vault (names, variables and masked keys, with `cell vault use NAME` to copy)
and learned rules (add, remove, learning on or off).

Pages do not wait for each other: a slow answer (quota, a log scan, doctor)
holds up nothing else, two requests for the same thing share one piece of
work, and usage and quota are worked out in the background as soon as
`cell ui` starts. Only changes take turns, because they rewrite the config.

It is built to stay yours: the socket listens on `127.0.0.1` only; every
request must name that address as its Host; the link the command prints
holds a random key, and nothing is served without the cookie it sets, so
another user of the same machine gets nothing; a change also needs the
page's own Origin and a per-run token. The page loads nothing from the
network. API keys are never sent to it (masked only, the vault's too), and
it has no field for one: `cell keys set` and `cell vault add` stay in the
terminal. On a server without a
desktop, `cell ui` prints the `ssh -L` line to reach it from your computer.

## Key vault

Every API key you use for your projects (not only LLM keys), stored once and
named `provider/api`, so you stop hunting through old projects for them:

```bash
cell vault add helius/rpc              # type the key hidden; you're asked its .env name (default HELIUS_RPC_KEY)
cell vault add openai --note "personal account"     # a bare provider becomes openai/api
cell vault import ~/work/old-bot/.env  # copy the keys out of an existing .env (shows them, asks first)
cell vault                             # list: name, variable, masked key, note
cell vault use helius/rpc openai       # write them into ./.env (owner-only) and git-ignore it
cell vault use helius/rpc=NEXT_PUBLIC_RPC_KEY       # same key, under the name this project expects
cell vault copy helius/rpc             # to the clipboard, never shown
cell vault show helius/rpc [--reveal]
cell vault remove helius/rpc
```

```
3 keys in ~/.config/cell/vault.toml (owner-only)
  helius/rpc          HELIUS_RPC_KEY      a1b2…9z   free tier
  openai/api          OPENAI_API_KEY      sk-p…Xy   personal account
  telegram/bot-token  TELEGRAM_BOT_TOKEN  1234…AA
```

`use` is how an agent picks keys. Tell it "take the keys you need from the
vault" and it runs `cell vault use NAME…`. The values go straight from the
vault into the project's `.env` and never pass through the chat. `use` refuses
to write into a file git already tracks, and adds the file to `.gitignore`
(even before `git init`), so an auto-commit hook can't push your keys.

Keys sit unencrypted in an owner-only file (mode 0600). That is the same
protection `.env` files and `~/.aws/credentials` get: anyone logged in as you
can read them. `cell doctor` checks the permissions.

## How isolation works

Each runtime knows one environment variable that relocates its home directory:

- `claude` → `CLAUDE_CONFIG_DIR`
- `codex` → `CODEX_HOME`
- `gemini` → `GEMINI_CLI_HOME` (it makes its `.gemini` home inside that folder)
- `kimi` → `KIMI_CODE_HOME`
- `antigravity`, `opencode` → none: see [A CLI with one home](#a-cli-with-one-home-antigravity)

`cell run max` creates `.claude-env-max/` in the current project, merges
cell-managed keys into `settings.json` (`env`, `model`, `permissions`,
`hooks` — everything else in the file is left alone), writes or links the
persona file, then **replaces itself** with the runtime (`exec`), so Ctrl-C
goes to the runtime alone. That's the whole trick — verify it with
`cell show max`.

Model handling is deliberately gentle: the blueprint model is seeded into a
new env, and re-applied only when you `cell edit --model`. Your in-app
`/model` choice survives between runs. Runtimes without a settings file
(kimi, custom) get the model as a flag on every launch; `cell run --model X`
overrides for one session.

Add a runtime that isn't built in:

```bash
cell runtime add opencode --binary opencode --env-var OPENCODE_CONFIG_DIR \
    --model-flag=--model --prompt-flag=run
cell add oc --runtime opencode --provider openai --model gpt-5.5
```

A custom runtime receives the provider's key as its `key_env` variable
(`OPENAI_API_KEY` here) plus the relocation variable; nothing else is assumed.

### A CLI with one home (antigravity)

Google's Antigravity CLI (`agy`) has no variable that moves its home, and it
keeps the Google login in the system keyring. So it is not isolated: every
project shares `~/.gemini` and one login. cell still runs it like any other
blueprint:

```bash
cell runtime install antigravity         # the official installer, shown before it runs
cell add agy --runtime antigravity --login
cd my-project
cell agy                                 # first time: agy opens the Google sign-in, once for all projects
cell agy -p "explain this codebase"
cell agy -c                              # continue this folder's latest conversation
cell sessions                            # this folder's conversations, newest first (--all: every folder)
cell agy -r 3f2a9c1e                     # open one by its short id, from any folder
cell edit agy --model MODEL              # optional: without it agy keeps your /model choice
cell edit agy --permissions plan         # plan, accept-edits, auto, or bypass (never asks)
```

What differs from an isolated runtime:

- The env dir (`.antigravity-env-agy/`) holds cell's marker file, and the
  folder's memory when no claude env is there. Login, settings and
  conversations stay in `~/.gemini`; `cell clean` never touches it.
- A persona is copied to `.agents/rules/cell-agy.md` in the project (agy reads
  its rules from there), refreshed on every run and kept out of git. A file of
  that name that cell did not write is left alone.
- Conversations are kept per folder, by agy itself. `cell agy -c` continues
  this folder's latest one. A folder that has none continues the one of the
  nearest folder above it (cell says so before it opens), and when there is
  none there either, a new one starts.
- `cell sessions` shows agy's own list (`agy conversations list`), cut down to
  this folder with the help of the folder records in agy's home;
  `cell sessions --all` shows every conversation with its folder. Without
  those records it is one list for every folder.
- `cell learn` learns from agy chats too
  ([how](#self-improving-instructions)).
- `cell agy -r ID` opens a conversation from any folder, and it then counts as
  that folder's latest. `cell agy -r` without an ID is refused with the
  commands that work: agy resumes by ID only and has no picker flag.
- Memory is per folder. agy keeps none, so on every `cell agy` cell writes
  `.agents/rules/cell-agy-memory.md` (kept out of git): how to use this
  folder's memory, and its index (`MEMORY.md`) as it is now. Where a claude
  env exists in the folder, that is Claude Code's memory for the folder, so
  both agents read and write the same notes. A folder without one gets
  `.antigravity-env-agy/memory/`. No folder is told of another folder's
  memory. `cell show agy` prints where it is.
- Skills and hooks reach agy through one plugin of cell's own,
  `~/.gemini/config/plugins/cell`, refreshed on every `cell agy`. It carries
  the skills every claude env gets (`/recall`, `/arm`, `/voice`: whatever is in
  `~/.config/cell/seed/claude/skills/`) and two of your hooks: `stop` (after
  each turn) and `post_tool_use` (after agy writes or edits a file). agy runs
  them only in folders where `cell agy` was started. Your hook commands stay
  as they are: cell hands them the same input Claude Code gives, runs them in
  the project folder, and passes a note they return on to the agent.
  Off for one blueprint: `cell edit agy --no-hooks stop post_tool_use`.
  Off altogether: `agy plugin disable cell`. A folder of that name that cell
  did not write is left alone. agy has no event for the other hooks.
- A Gemini API key instead of the subscription: `cell add agk --runtime antigravity`
  then `cell keys set google`. cell passes the setting agy needs to use the key.
- `cell doctor` asks agy whether it is signed in.

Any other CLI without such a variable: `cell runtime add NAME --binary BIN --shared-home`.

## Hooks and seed files

Claude Code hooks you want in *every* env live once in your config:

```bash
cell hooks set stop 'git add -A && git commit -qm "auto: $(date -u +%FT%TZ)" || true'
cell hooks import .claude-env-max     # or copy them from an env helo made
cell edit max --no-hooks stop          # per-blueprint opt-out
```

The antigravity runtime runs `stop` and `post_tool_use` too
([how](#a-cli-with-one-home-antigravity)); `cell hooks` says which.

`cell hooks import` also copies the env's `hooks/` scripts into
`~/.config/cell/seed/claude/`. Everything under `seed/<runtime>/` is copied
into each new env dir of that runtime (never overwriting), so hook scripts,
a `settings.json` baseline, or anything a runtime expects is there on first
launch.

## Self-improving instructions

```bash
cell learn on        # turn it on (needs a claude blueprint with a persona file)
cell learn           # rules learned so far, each with the words of yours that prompted it
cell learn remove 2  # drop one
cell learn add "Never push without asking."   # add your own
cell learn move 7    # rule 7 only matters in this project: keep it here, not everywhere
cell learn merge     # list full? merge rules that overlap (shows the proposal, asks first)
cell learn now       # analyse the latest session in this folder right away
cell learn log       # what happened after each session
cell learn off
```

When a Claude Code session ends, a `SessionEnd` hook hands it to cell in the
background, so quitting stays instant. cell asks the same env, headless with
no tools, no hooks and nothing saved, which corrections or lasting
preferences you expressed. At most three short rules come back per session.
Each must quote your own words, so nothing is inferred from what the
assistant did by itself. Rules are written into a marked block at the end of
the blueprint's persona `CLAUDE.md`, so every later session follows them:

```
<!-- cell:learned:start … -->
## Learned from past sessions

- Show the exact working command in every error message.
<!-- cell:learned:end -->
```

A rule that only makes sense in one project (its data, files or tools) goes
into that project's own `CLAUDE.local.md` instead: Claude Code loads it only
there, and cell keeps it out of git (the repo's `.git/info/exclude`, and your
global git ignore file, so a repo created later can't commit it either). Rules that read
like planted instructions ("ignore previous instructions", a download piped
into a shell, a key value, hidden markup) are refused, whoever adds them.

Antigravity chats are learned from as well, when the blueprint has a persona
file. agy never says when a chat ends, so it tells cell of each turn (the
`Stop` hook in [cell's plugin](#a-cli-with-one-home-antigravity)) and cell
reads the chat once its log has been quiet for 10 minutes, at the next
`cell run` or turn; `cell learn now` reads the one in this folder at once.
The analysis is still the headless claude call, because that one runs
without tools: it uses a claude env of the same project, else the one
learning used last. The rules land in the same persona file, and the copy
agy reads also carries the rules learned for that project.
Off for one blueprint: `cell edit agy --no-hooks session_end`.

Sessions with fewer than three prompts are skipped, a session is analysed
only once (a resumed one only for its new prompts), and the list for
everywhere holds 25 rules (15 per project). When it is full, `cell run`
says so once a day and `cell learn merge` proposes a shorter list that keeps
every instruction; nothing changes until you say yes. Each analysis is one
short `sonnet` call on that env's login, with the env's own login rules
(an ambient `ANTHROPIC_API_KEY` is removed for a subscription login).

## History and undo

```bash
cell history         # every recorded change to ~/.config/cell, newest first
cell history 3       # change 3 in full: files and lines
cell undo            # take back the newest change (asks first; -y skips the question)
cell undo 3          # take back change 3
```

`~/.config/cell` is a private git repo that is never pushed anywhere. Every
`cell learn` change is recorded with what changed, and edits made by hand or
by an agent (to guides, tools, templates, seed files) are recorded as their
own change at your next `cell run`, before cell changes anything, so undoing
a cell change never takes your own edits back. An undo is itself a change:
undo it to redo. `config.toml` (it can hold keys), the key vault, `.env` and
key files (at any depth, editor copies included) are never recorded: they are
left out before git sees them. `cell doctor` checks that the history has no
remote and never held a key file. If `~/.config/cell` is already a git repo
of your own, cell leaves it alone and the history stays off.

## Voice input & read-aloud

Speak a prompt instead of typing it, transcribe voice notes, or hear the
agent's latest answer read aloud with one key press.

```bash
cell voice setup                          # own venv + faster-whisper + Edge neural TTS, /voice skill
cell voice hotkey                         # bind Ctrl+Alt+S (XFCE) to play/stop reading the latest answer
cell voice speak                          # read the latest agent answer aloud (--clipboard, or pass TEXT)
cell voice speak --toggle                 # play latest answer, or stop if already speaking
cell voice stop                           # stop speaking right away
cell voice listen                         # records until you pause 1.5 s (or Enter), prints the text
cell voice transcribe note.ogg memo.m4a   # voice notes from your phone -> text
cell run max --voice                      # speak the opening prompt, then the session starts
cell run max -p "$(cell voice listen -q)" # one-shot: status goes to stderr, text to stdout

cell voice setup --model turbo            # bigger/better models: base, small, medium, large-v3, turbo
cell voice setup --language hi            # force a language (default: auto-detect)
cell voice setup --engine api --api-url https://api.groq.com/openai/v1 \
    --api-model whisper-large-v3-turbo --api-key-env GROQ_API_KEY     # or: cell keys set voice
```

`cell voice speak` strips markdown symbols, links and long code blocks so answers
read naturally, switches automatically between English and Lithuanian neural
voices (with local `espeak`/`say` fallback offline), and auto-captures each
Antigravity reply through the stop hook. Press `Ctrl+Alt+S` once to start
listening and press it again to stop immediately.

Inside Claude Code every env gets a `/voice` skill (seeded from
`~/.config/cell/seed/claude/skills/voice/`): type `/voice` and speak, or paste
a voice-note path and say "listen to this"; the agent runs the commands above
and acts on the transcript. For other runtimes, add the same two commands to
the persona file.

Recording uses `parecord`, `arecord` or `pw-record` (whichever exists), 16 kHz
mono. A custom recorder is one config line:
`recorder = "ffmpeg -f alsa -i hw:1 -ac 1 -ar 16000 -f s16le -"`. `cell doctor`
checks the engine, model and recorder; `listen` refuses a recording that is
pure silence (typical for a VM without audio input enabled).

## Desktop arm

An agent in a terminal has no pointer: it cannot press a button in Chrome or
see what a window shows. `cell arm` gives it eyes and hands on your desktop.

```bash
cell arm setup                        # checks the desktop, seeds the /arm skill for claude envs
cell arm web open https://example.com # fast browser control via Chrome DevTools (127.0.0.1 only)
cell arm web snap                     # list visible buttons/links/inputs as @1, @2, ...
cell arm web click @1                 # click @N, text or CSS selector (~20-50 ms, zero OCR)
cell arm web type @2 "hello" --enter  # type into input (--clear); also: goto, text, js, shot, tabs, close
cell arm tree -w Thunar               # Linux AT-SPI2 UI tree (~30-120 ms, no screenshot/OCR)
cell arm do -w chrome 'click --text "Search" ; type "hello" --enter ; wait --still' --look
                                      # chain multiple actions in one process/connection
cell arm open chrome                  # focuses Chrome if it is open, starts it otherwise
cell arm look                         # screenshot -> prints a PNG path the agent reads
cell arm click 412 96 --look          # click that spot of the screenshot, then a new screenshot
cell arm click --text "Allow" -w chrome   # tries AT-SPI2 tree first on Linux, then fast 2-stage OCR (--ocr forces OCR)
cell arm find "Send" -w chrome        # where those words are (X Y); no words: all text of the window
cell arm type "hello" --enter -w chrome   # type into a window (--paste for long text)
cell arm key ctrl+l                   # keys: ctrl+a Delete, alt+Tab, F5, Return, --times 3
cell arm scroll down 5 --at 600 400   # also: move X Y, drag X1 Y1 X2 Y2, click --right/--double/--hold ctrl
cell arm windows                      # open windows; focus NAME, close NAME
cell arm wait --still -w chrome       # until that window stops changing; --window NAME, --gone NAME, or seconds
```

How it works:

1. **Web fast lane (`cell arm web`).** Connects to a dedicated Chrome/Chromium
   profile over local Chrome DevTools Protocol (`127.0.0.1:9222`, stdlib
   WebSocket, reuses one tracked tab). Reads interactive elements (`snap`),
   clicks (`click @N`), types (`type @N "text"`), extracts text (`text`), runs
   JS (`js`) and captures PNGs (`shot`) in ~20–50 ms with zero OCR.
2. **Desktop UI tree (`cell arm tree`) & batching (`cell arm do`).** On Linux,
   `tree` reads visible buttons, inputs and labels straight from AT-SPI2
   without taking a screenshot; `click --text` tries AT-SPI2 automatically
   before falling back to OCR. `do` chains multiple actions in one process and
   one X11 connection (`--steps JSON`, `;`/newline-separated, or `-` stdin).
3. **Look.** The screenshot is shrunk to a size every model reads without
   resizing it again (a 2560x1600 screen becomes 1280x800), and the pointer
   is drawn on it as a red cross.
4. **Point.** Every `X Y` the agent passes is a pixel position in the last
   screenshot it took. The arm converts it to real screen pixels, so nobody
   does scaling math. `--real` takes real pixels instead.
5. **Check.** `--look` on an action takes a fresh screenshot right after it.
   Small text: `cell arm look --window NAME` (one window, sharper) or
   `--zoom X Y W H` (enlarge a box of the last screenshot).
6. **Read.** `click --text` and `find` read the words on the screen, so the
   agent can press "Allow" without guessing pixels, and read small print as
   text. This part needs the `tesseract` program:
   `sudo apt install tesseract-ocr` (more languages: `tesseract-ocr-lit`,
   `-deu`, …). Searching for specific text runs a fast sparse pass first and
   only falls back to the heavier dark-ink multi-pass scan if needed. Name the
   window with `-w NAME` (without it the active window is read, unless that is
   the agent's own terminal; `--screen` reads every window, slowly). It clicks
   by itself only when exactly one label says exactly those words; "Allow"
   inside "Don't allow" is listed for `--nth N`, never clicked silently.
   Everything else works without tesseract.

Inside Claude Code every env gets an `/arm` skill (seeded from
`~/.config/cell/seed/claude/skills/arm/`), so you can just say "open Chrome
and press the blue button". A newer cell brings a newer skill text: the seed
and each env's copy are updated on the next `cell run`, unless you edited
them (delete the "managed by cell" line to keep your own version). Other
runtimes: `cell arm -h` explains itself.

What keeps it safe to leave on:

- `cell arm off` stops every agent from seeing or touching the desktop;
  `cell arm on` brings it back.
- `type` and `key` say which window got the keys, refuse to type into the
  terminal the agent itself runs in, and stop at once if the focus moves to
  another window (the target closed, a dialog popped up).
- A terminal may be another agent's session: `open terminal` always starts a
  new one, and typing into or closing a terminal needs its app name or window
  id, never just a word from its title.
- Every agent keeps its own "last screenshot", so two agents working at the
  same time never click by each other's pictures. They still share one
  pointer; the arm says so when another agent used it seconds ago.
- `-w NAME` on click, move, drag and scroll brings that window to the front
  first and refuses if the spot shows something else (another app's window
  or notification bubble on top of it), so that cannot take the click. The
  app's own menus and pop-ups are fine.
- `cell arm log` shows what was done, with the window each action landed on.
  Every click keeps a small picture of what was pressed (the last 200), so
  you can see later what an agent agreed to. Typed text is never written to
  the log, only its length. `--paste` gives the clipboard its old text back.
- Screenshots live in `~/.cache/cell/arm/` (owner-only, the last 20), never
  in a project. Apps the arm starts do not inherit the agent's API keys.

On macOS it uses CoreGraphics, `screencapture` and `osascript` (allow your
terminal app under System Settings › Privacy & Security, in both Screen
Recording and Accessibility; shortcuts use `cmd` where Linux and Windows use
`ctrl`). On Windows it uses `user32` and `gdi32`. Both are plain `ctypes`:
still nothing to install. A Wayland login cannot be driven by any program;
`cell arm` explains how to pick the Xorg session instead.

On Linux it drives X11 desktops through `libX11` and `libXtst`, which a desktop
already has; cell itself stays one stdlib-only file. Wayland does not let a
program see the screen or move the pointer, so there the arm says so and
stops. An agent started outside the desktop session (a service) has no
`DISPLAY`: `cell arm setup --display :0` points the arm at the desktop.

## Your config

`~/.config/cell/config.toml` (override with `$CELL_HOME`). Plain TOML, hand-editable, chmod 600:

```toml
[blueprints.max]
runtime = "claude"
provider = "anthropic"
model = "opus"
auth = "login"               # subscription login; no key anywhere
persona = "/home/me/.config/cell/templates/coding.md"
permissions = "bypass"

[blueprints.glm]
runtime = "claude"
provider = "zai"
model = "glm-5.3"

[keys]
zai = "..."

[providers.myproxy]          # any Anthropic-compatible endpoint
base_url = "http://localhost:4000"
key_env = "MYPROXY_KEY"
auth = "token"

[runtimes.opencode]          # any CLI
binary = "opencode"
env_var = "OPENCODE_CONFIG_DIR"
model_flag = "--model"

[hooks]
stop = "..."

[voice]                      # written by `cell voice setup`
engine = "local"             # or "api"
model = "small"
language = ""                # auto-detect

[arm]                        # written by `cell arm setup` / `cell arm on|off`
enabled = true
display = ""                 # "" = $DISPLAY; ":0" for agents started outside the desktop session
max_edge = 1568              # screenshots: longest side ...
max_pixels = 1150000         # ... and total pixels a model reads without resizing
keep_clicks = 200            # pictures of what was clicked (0 = none)
ocr_lang = ""                # "" = every installed tesseract language, or e.g. "eng+lit"
```

## API key priority

`--api-key` flag > blueprint literal > blueprint `--api-key-env` var > global `keys` >
provider env var (`ANTHROPIC_API_KEY`, `ZAI_API_KEY`, …) > provider fixed token (ollama).

`--login` blueprints skip all of that: the runtime signs in itself and any
ambient key is stripped from its environment. Prefer `--api-key-env MY_KEY`
if you don't want keys on disk at all.

## Migrating from helo

```bash
cell import --dry-run      # reads ~/.config/helo/config.toml and ./*/.helo.toml
cell import                # blueprints, personas (claude_md), permissions, keys
cell hooks import .claude-env-max
cell doctor
```

helo's `api_key = "max"` becomes `auth = "login"` — whether it sits in the
blueprint or once per provider under helo's `[keys]`. A login-capable provider
(anthropic, kimi) with no key anywhere is imported as login too. Existing env dirs are
reused as they are; cell only touches the keys it manages.

## Tests

```bash
python3 -I -m unittest discover -s tests -v   # offline, in a temporary fake home
```

The arm's pointer and keyboard tests run on a private, invisible X server
(Xvfb) and are skipped where `Xvfb` or `xterm` is missing; the text-reading
part of that test runs where `tesseract` is installed. Your real desktop is
never touched.

## License

MIT
