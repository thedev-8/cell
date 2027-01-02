# Cell Command — Design Note

## 1. Subject, Audience, One Job
- **Subject:** `Cell Command` (`cell hub`) — a local-first web master console that upgrades `cell` from a CLI wrapper into a single-screen command desk where one main agent (Antigravity `agy` by default, switchable per topic or turn to Claude `max` or local Strata `qwen`) coordinates every project, background session, systemd service, and schedule on the user's Linux workstation.
- **Audience:** Single technical power-user running multiple AI coding agents, local LLM inference, and always-on services on one VM.
- **One job:** Talk to one chief agent, steer active workstreams, approve or retry flagged runs, and inspect or control any project or service without juggling six terminal windows.
- **Single primary action:** Send or steer a live agent turn from the persistent command composer.

## 2. Concrete Physical Reference
- **Reference:** An analog broadcast master control desk and machined studio console (SSL / Neve / Braun matte anodized dark charcoal chassis with warm phosphor-amber metering strips and recessed hardware keybeds).
- **Why this fits:** A workstation command desk is stared at for hours next to terminal and code windows. Matte warm charcoal removes harsh glare while crisp 1px machined borders, recessed input wells, and disciplined amber status lights separate live signals (active agent, error, needs-OK) from quiet workspace chrome.
- **Explicitly rejected:** Dark navy + purple/indigo gradients, neon glows, frosted glassmorphism, generic card-soup dashboards, fake metrics, or cloning Forge's layout.

## 3. Palette (Warm Obsidian & Cell Ember)
| Role | Hex | Usage |
| --- | --- | --- |
| Ground | `#121110` | Primary matte obsidian canvas |
| Panel / Rail | `#1B1917` | Sidebar rail, header bar, inspector column, dispatch deck |
| Recessed Well | `#24211E` | Inputs, code blocks, active rows, secondary buttons |
| Hairline Rule | `#2F2B27` | 1px structural dividers (border-only edge treatment; no heavy drop shadows) |
| Primary Ink | `#EDE8DF` | Warm parchment text (>13:1 contrast on `#121110`) |
| Muted Ink | `#A69D91` | Labels, timestamps, secondary metadata (~6.4:1 contrast on `#121110`, WCAG AA) |
| Signal Accent | `#E8751A` | Cell Ember — active route marker, primary CTA, focus ring, live running indicator |
| State OK | `#5EA87E` | Running services, healthy streams, completed checks |
| State Warn | `#E5B54A` | Needs-OK inbox items, paused/degraded services, quota warnings |
| State Error | `#DF5B4E` | Failed runs, stopped/failed services, destructive confirmation |

## 4. Typography
- **UI & Prose:** `IBM Plex Sans` (bundled locally via `@fontsource/ibm-plex-sans`) — crisp technical legibility, distinct numerals, zero AI-escape cliché.
- **Technical Data Only:** `IBM Plex Mono` (bundled locally via `@fontsource/ibm-plex-mono`) — reserved strictly for file paths, git branches, tool parameters, systemd unit names, session IDs, and live numeric telemetry (`tabular-nums`).
- **Fixed 5-step type scale:**
  - `22px` (`1.375rem`, 600) — View heading
  - `17px` (`1.0625rem`, 600) — Panel / Topic title
  - `15px` (`0.9375rem`, 400/500) — Chat prose & primary body
  - `13px` (`0.8125rem`, 400/500) — Controls, table cells, metadata
  - `11.5px` (`0.71875rem`, 500) — Hardware deck telemetry readouts & compact badges

## 5. Layout Architecture
```text
+-----------------------------------------------------------------------------+
| [Sidebar 228px]  | [Active View Header: Blueprint / Effort / Voice / Lock]  |
|                  |----------------------------------------------------------|
|  CELL COMMAND    |                                                          |
|  - Command       |  Primary Working Surface (Command / Topic / Inbox /      |
|  - Topics (N)    |  Projects / Services / Schedules / Cell & Quotas)        |
|  - Inbox (N)     |                                                          |
|  - Projects      |  (In Topics: 2-pane Chat + Right Goal/Todos/Runs Rail)   |
|  - Services      |                                                          |
|  - Schedules     |----------------------------------------------------------|
|  - Cell & Quotas |  [Composer: text + mic + Send / Steer + Stop]            |
|                  |                                                          |
|  ACTIVE TOPICS   |                                                          |
|  - ...           |                                                          |
+------------------+----------------------------------------------------------+
| [Live Dispatch Deck 36px: Local LLM tok/s & Cache | Agents | VM | Services] |
+-----------------------------------------------------------------------------+
```
- **Mobile (`375px`):** Sidebar collapses into a 44px-tap-target top drawer button; right Topic inspector collapses into a toggle tab (`Chat` / `Goal & Tasks`); bottom Dispatch Deck scrolls horizontally without overflowing the viewport.

## 6. One Signature Element
- **The Live Dispatch Deck** pinned to the bottom edge: a 36px hardware-style metering strip fed by WebSocket telemetry showing real local LLM inference (`tok/s`, RAM cache MiB, VRAM), live running agent count, VM load & RAM, and user systemd service health (`active/total`). Every meter is clickable and navigates straight to its live inspector.

## 7. Real Material Only
- Zero mock projects, zero fabricated logs, zero invented counts.
- Every project row is scanned from `WORK_ROOT`, every service from `systemctl --user`, every blueprint/vault/rule from `~/.config/cell`, every session from Antigravity/Claude storage, and every local LLM metric from the configured local provider's live `/metrics` and `/props`.
