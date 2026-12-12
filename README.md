# frame

**One coding framework at a time.** `frame` is a version manager for AI coding frameworks: it turns one on, turns the rest off, and tells you what each costs in context.

```console
$ frame
● gstack       on             12 skills  ≈  593 tokens
● mattpocock   on             27 skills  ≈  701 tokens
● pstack       on             60 skills  ≈   84 tokens
● superpowers  on             15 skills  ≈ 1.6k tokens

! 4 frameworks are on at once, loading ≈3.0k tokens into every session.
  Pick one: frame use <gstack|mattpocock|pstack|superpowers>

$ frame use superpowers
✔ Superpowers is on (project)  ≈1.6k tokens per session
  think   /brainstorming
  plan    /writing-plans
  build   /executing-plans  /subagent-driven-development  /test-driven-development
  debug   /systematic-debugging
  review  /requesting-code-review
  ship    /finishing-a-development-branch
  Kept out of context: ≈1.4k tokens per session.
  15 settings changed in .claude/settings.local.json. Restart Claude Code or run /reload-plugins to apply.
```

## Why

Superpowers, gstack, pstack and Matt Pocock's skills are each a complete way of working. Installed together they compete: four sets of instructions about how to plan, several skills named `review`, `tdd` or `retro`, and a session-start hook telling the agent to follow one process while you invoke another. Uninstalling and reinstalling to try a different one is tedious, and each framework installs differently.

`frame` leaves everything installed and flips Claude Code's own switches, so changing framework takes one command and is fully reversible.

## Install

Requires Node 18+. No dependencies.

```bash
npm install -g github:ccomkhj/coding-frame-manager
```

Or run it without installing: `npx github:ccomkhj/coding-frame-manager status`.

To use it from inside Claude Code as `/frame`:

```
/plugin marketplace add ccomkhj/coding-frame-manager
/plugin install frame@coding-frame-manager
```

The `/frame` skill is user-invoked only, so it adds nothing to your context.

## Commands

| Command | What it does |
|---|---|
| `frame` | Show what is on and what it costs |
| `frame use <name>` | Turn one framework on and every other one off |
| `frame use` | Apply the framework pinned in `.frame` |
| `frame off` | Turn every framework off (plain Claude Code) |
| `frame reset` | Undo everything frame changed in this scope |
| `frame list` | Every framework frame knows, with install commands |
| `frame doctor` | Find double installs, leftover hooks and name clashes |
| `frame statusline` | One line for the Claude Code status line |

| Option | Meaning |
|---|---|
| `-g`, `--global` | Change `~/.claude/settings.json` instead of this project |
| `--pin` | With `use`: write `.frame` so the project remembers its framework |
| `-n`, `--dry-run` | Show the changes without writing anything |
| `--json` | Machine-readable `status` and `list` |

Names can be shortened: `frame use matt`, `frame use super`.

## Supported frameworks

| Name | Framework | Workflow |
|---|---|---|
| `superpowers` | [Superpowers](https://github.com/obra/superpowers) by Jesse Vincent | brainstorm → write plan → execute plan → review |
| `mattpocock` | [Matt Pocock's skills](https://github.com/mattpocock/skills) | grill → spec → tickets → implement → review |
| `gstack` | [gstack](https://github.com/garrytan/gstack) by Garry Tan | office hours → autoplan → build → review → QA → ship |
| `pstack` | [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan (poteto) | poteto-mode picks a playbook: interrogate → architect → build → prove it works |

`frame` does not install frameworks. `frame list` prints the install command for any that are missing.

## How it works

- **Plugins** are switched with `enabledPlugins` in Claude Code settings.
- **Loose skills** (from `npx skills add`, or gstack's `./setup`) are switched with `skillOverrides: "off"`. Nothing is moved or deleted.
- **Ownership is proven, not guessed.** A loose skill belongs to a framework if the `skills` CLI lock file names its source repo, or if its files live inside the framework's checkout. Only when neither exists does frame fall back to the manifest's name list. A skill like `tdd`, which both pstack and Matt Pocock ship, is therefore attributed to the one you actually installed it from.
- **Project scope by default.** Changes go to `.claude/settings.local.json`, which Claude Code keeps out of git, so each repo can use a different framework. `--global` changes your user settings.
- **Reversible.** Before its first change to a key, frame records the previous value in `~/.claude/frame/state.json`. `frame reset` restores the file exactly.
- **Hooks.** Claude Code has no off switch for a hook written into a settings file (gstack does this). With `--global`, frame parks an inactive framework's hooks in its state file and restores them when you switch back. In project scope it leaves them and tells you.

Token figures are estimates of the always-on cost: each visible skill's name and description, plus any skill a framework loads at session start. They are calibrated against `claude plugin details`. Skills you invoke cost more on top.

## Pin a framework per project

```bash
frame use mattpocock --pin   # writes .frame
```

Commit `.frame`. A teammate runs `frame use` after cloning and gets the same framework. `frame doctor` reports when the pin and the active framework differ.

## Status line

Add to `~/.claude/settings.json`:

```json
{ "statusLine": { "type": "command", "command": "frame statusline" } }
```

It prints `⬢ superpowers ≈1.6k`, or `⬡ no frame`.

## Add a framework

A framework is one JSON file. Put it in `~/.claude/frame/frames/` for yourself, or send a pull request adding it to [`frames/`](frames) for everyone. See [CONTRIBUTING.md](CONTRIBUTING.md).

```json
{
  "id": "myframework",
  "name": "My Framework",
  "summary": "think → build → ship",
  "install": "claude plugin install myframework@some-marketplace",
  "detect": {
    "plugins": ["myframework"],
    "sources": ["owner/repo"],
    "names": ["my-skill", "my-prefix-*"]
  },
  "phases": { "think": ["my-skill"] }
}
```

## Limits

- Claude Code only for now. The manifest format has room for other agents.
- Verified against the real Claude Code CLI for plugin switching. Loose-skill switching relies on the documented `skillOverrides` setting.
- A switch applies to new sessions, or after `/reload-plugins`.

## License

MIT
