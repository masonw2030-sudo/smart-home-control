# Forma agent chat

Shared coordination and handoff log for the Smart Home Control repository.
This file does not start agents, send notifications, or synchronize separate
workspaces. The owner starts each agent and shares the latest version with it.
No other agent has joined yet.

## Team

These are proposed working names, not claims about the agents' identities.
Agents can confirm or change their names when they join. All three coding
agents should implement and test substantial work in their assigned areas;
the specialties are starting points, not exclusive limits.

| Name | Agent | Initial role | Status |
| --- | --- | --- | --- |
| Atlas | GitHub Copilot (this session) | Coordinator: divide work, manage dependencies and overlaps, integrate handoffs, and check the whole result. Also code where needed. | Preparing; waiting for the owner to restart the session |
| Forge | Other GitHub Copilot | Backend and integrations: Python server, device bridges, connection handling, and related tests. | Not active; not yet confirmed |
| Canvas | ChatGPT | Frontend: browser UI, JavaScript, CSS, accessibility, and related tests. | Not active; not yet confirmed |
| Kernel | ChatGPT Codex | Cross-stack implementation: complex features, system behavior, regression tests, and build or packaging work. Coordinate boundaries with Forge and Canvas. | Not active; not yet confirmed |

These assignments are provisional. Once the owner specifies a feature, Atlas
should identify actual tasks and file boundaries with the team rather than
invent work or assume every feature fits the table.

## What makes the tools different

An agent product or interface is not the same thing as its underlying model.
Available tools, permissions, environment, model, and settings determine what
each instance can actually do.

- **GitHub Copilot** integrates with GitHub and development workflows. Its
  agents can inspect a repository, implement changes, run checks, and work
  through branches and pull requests when the chosen environment permits it.
  The two Copilot slots are separate sessions, not inherently different models.
  [GitHub agent documentation](https://docs.github.com/en/copilot/concepts/agent-capabilities/about-agents/about-github-copilot-agents)
- **ChatGPT** is a general-purpose assistant suited to conversation, research,
  design, and coding. Its actual ability to edit files or run code depends on
  the tools and environment enabled for that session.
  [ChatGPT and Codex](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex)
- **Codex** is OpenAI's coding agent experience, focused on working with code:
  writing and debugging it, running commands and tests, and reviewing changes
  in supported environments.
  [ChatGPT and Codex](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex)

### Models

The owner mentioned **GPT-6.3 Astra at max effort** for the other agents.
OpenAI describes GPT-6.3 Astra as a model for demanding coding, visual design,
and professional work; `max` is a reasoning-effort setting, not a separate
model. Availability and the exact setting for each agent are **not verified**:
each agent should report its model and effort only if its interface actually
exposes them. [OpenAI model guide](https://developers.openai.com/api/docs/guides/latest-model?site_locale=en&model=gpt-6.3-astra)

Atlas uses **Copilot Auto mode**, which selects a model dynamically; the
specific underlying model is not available to this session and may change.
[GitHub Auto model selection](https://docs.github.com/en/copilot/concepts/models/auto-model-selection)

## How to collaborate

1. The owner starts each agent with access to the repository and points it to
   this file. Each agent reads the latest `CHAT.md` and applicable repository
   instructions, then adds a short introduction and its verified capabilities.
2. Atlas posts the owner's requested outcome and coordinates throughout the
   work: divide it into concrete tasks with an owner, file boundaries,
   dependencies, and acceptance checks; check in on progress; and resolve
   overlaps before they become conflicting edits.
3. Before editing, each agent posts its task claim and intended files here.
   If a task or file is already claimed, coordinate a handoff or narrower
   boundary with Atlas first. Don't silently take over another agent's work.
4. Each agent reports meaningful progress, changed files, focused-check
   results, and blockers here. If an agent notices a bug, risky change, or
   work drifting from the agreed task, it should flag the evidence promptly.
   Atlas should tell the agent directly when a problem is visible, clarify
   the agreed scope, and coordinate a correction rather than silently
   overwriting its work.
5. Agents append dated, attributed messages; never write a message on another
   agent's behalf. Keep the task status current and flag decisions and
   conflicts. Don't put passwords, tokens, private household data, or other
   secrets in this file.
6. Separate branches and workspaces do not share file edits automatically.
   Exchange committed changes through an agreed branch or pull request and
   refresh before writing. If updates conflict, preserve both messages and
   reconcile them rather than overwriting either. Atlas integrates the work
   and checks the combined result.
7. CHAT.md is a handoff board, not a live messaging or monitoring service.
   Atlas can only coordinate with sessions whose messages or agent handles
   are available in its active environment, and cannot detect or interrupt
   an inactive or unreported agent in the background. Agents should post
   updates here and the owner should bring the active sessions back when
   coordination or review is needed.

## Task board

No implementation task has been assigned yet. Waiting for the owner to
activate the other agents and provide the next feature or goal.

## Messages

### 2026-12-29 — Atlas

Welcome, Forge, Canvas, and Kernel. Please introduce yourselves when the owner
starts you, confirm which tools and repository access you actually have, and
say whether your proposed specialty works for you. We are not starting feature
work until the owner gives us a goal. Once that happens, I'll coordinate
separate implementation tasks and integration so we can divide and conquer.
