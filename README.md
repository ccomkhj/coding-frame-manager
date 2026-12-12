# frame

**One coding framework at a time.** Install any of the popular agent frameworks with one command, switch between them with one command, and keep the ones you are not using out of your context.

```console
$ frame install superpowers        # install it and turn it on
$ frame use mattpocock             # switch: this one on, every other one off
$ frame off                        # plain Claude Code
```

## Why it matters

Superpowers, gstack, pstack and Matt Pocock's skills are each a complete way of working. Installed side by side, they all load into every session:

```console
$ frame
● gstack       on             12 skills  ≈  593 tokens
● mattpocock   on             27 skills  ≈  701 tokens
● pstack       on             60 skills  ≈   84 tokens
● superpowers  on             15 skills  ≈ 1.6k tokens

! 4 frameworks are on at once, loading ≈3.0k tokens into every session.
```

That costs you twice.

**Mixed frameworks confuse the agent.** Each one tells the agent how to plan, build and review, and they disagree. Several ship skills with the same job or the same name (`tdd`, `review`, `retro`, `code-review`). Superpowers adds a session-start instruction to check its skills before every task, while you may be driving a different framework's workflow by hand. The agent has to pick between 114 skills from four authors, and research on tool selection finds that accuracy drops as the number of overlapping options grows ([Repantis et al., 2026](https://arxiv.org/abs/2605.24660)).

**Context is a budget.** Anthropic describes models as having a limited "attention budget", where every extra token competes with the ones that matter ([Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)). Chroma tested 18 models and found that performance degrades as input grows, even on simple tasks, and that irrelevant but similar-looking content makes it worse ([Context Rot](https://research.trychroma.com/context-rot)). Instructions from a framework you are not using are exactly that kind of content.

The usual fix is to uninstall and reinstall, and each framework installs differently. `frame` leaves everything installed and flips Claude Code's own switches instead.

## Install

Requires Node 18+. No dependencies.

```bash
npm install -g github:ccomkhj/coding-frame-manager
```

To use it inside Claude Code as `/frame` (user-invoked only, so it adds nothing to your context):

```
/plugin marketplace add ccomkhj/coding-frame-manager
/plugin install frame@coding-frame-manager
```

## Frameworks

| One command | Framework | Workflow |
|---|---|---|
| `frame install superpowers` | [Superpowers](https://github.com/obra/superpowers) by Jesse Vincent | brainstorm → write plan → execute plan → review |
| `frame install mattpocock` | [Matt Pocock's skills](https://github.com/mattpocock/skills) | grill → spec → tickets → implement → review |
| `frame install pstack` | [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan (poteto) | poteto-mode picks a playbook: interrogate → architect → build → prove it works |
| `frame install gstack` | [gstack](https://github.com/garrytan/gstack) by Garry Tan | office hours → autoplan → build → review → QA → ship |

`frame install` runs the framework's own official install commands, then switches to it. Already installed some other way (plugin marketplace, `npx skills add`, gstack's `./setup`)? `frame` finds it and manages it the same.

After every switch you get that framework's commands by phase:

```console
$ frame use superpowers
✔ Superpowers is on (project)  ≈1.6k tokens per session
  think    /brainstorming
  plan     /writing-plans
  build    /executing-plans  /subagent-driven-development  /test-driven-development
  debug    /systematic-debugging
  review   /requesting-code-review
  ship     /finishing-a-development-branch
  Kept out of context: ≈1.4k tokens per session.
```

## Commands

| Command | What it does |
|---|---|
| `frame` | Show what is on and what it costs in context |
| `frame install <name>` | Install a framework and turn it on |
| `frame use <name>` | Turn one framework on and every other one off |
| `frame off` | Turn every framework off |
| `frame reset` | Undo everything frame changed |
| `frame list` | Every framework frame knows |
| `frame doctor` | Find double installs, leftover hooks and name clashes |

Options: `-g` changes your user settings instead of this project, `--pin` writes `.frame` so a repo remembers its framework (teammates run `frame use`), `-n` shows changes without writing. Names can be shortened: `frame use matt`.

## How it works

- **Nothing is moved or deleted.** Plugins are switched with Claude Code's `enabledPlugins`, loose skills with `skillOverrides`.
- **Per project by default.** Changes go to `.claude/settings.local.json`, so each repo can use a different framework.
- **Reversible.** frame records each setting's previous value before changing it. `frame reset` restores the file exactly.
- **Ownership is proven, not guessed.** A loose skill belongs to a framework when the `skills` CLI lock file names its source, or its files live in the framework's checkout. Name matching is only the fallback, so a `tdd` skill is attributed to the framework you installed it from.
- **Hooks.** gstack writes hooks into your user settings, which Claude Code cannot switch off per project. `frame use <name> -g` parks them and restores them when you switch back; otherwise frame warns you.

Token figures estimate the always-on cost: each visible skill's name and description, plus anything a framework loads at session start. They are calibrated against `claude plugin details`.

## Tested against real Claude Code

Switching was checked by starting real Claude Code sessions and reading what each one loaded:

| Setup | Result |
|---|---|
| All four installed as marketplace plugins | Each `frame use` left exactly one framework's plugin loaded; `frame off` left none; `frame reset` brought all four back |
| Loose skills from `npx skills add` (project and user level) | Only the active framework's skills were visible to the session |
| `frame install` from a clean machine | Superpowers, Matt Pocock's skills and pstack installed and switched in one step |

Not yet run end to end: `frame install gstack` (its setup needs Bun) and parking gstack's hooks in a live session. Both are covered by automated tests only.

## Add a framework

A framework is one JSON file: put it in `~/.claude/frame/frames/` for yourself, or send a pull request to [`frames/`](frames). No code changes. See [CONTRIBUTING.md](CONTRIBUTING.md).

Status line: set `"statusLine": { "type": "command", "command": "frame statusline" }` to show `⬢ superpowers ≈1.6k`.

Claude Code only for now. MIT licence.
