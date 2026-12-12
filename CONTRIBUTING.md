# Contributing

## Adding a framework

Add one file, `frames/<id>.json`. No code changes are needed.

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Lowercase name used on the command line. Must match the file name. |
| `name` | yes | Display name. |
| `summary` | no | The workflow in one line, shown by `frame list`. |
| `homepage`, `author` | no | Credit and a link. |
| `install` | no | Commands `frame install` runs, each a list of arguments: `[["claude", "plugin", "install", "x@y"]]`. No shell is used; a leading `~/` is expanded. Use the framework's official install steps only. |
| `detect.plugins` | one of these four | Claude Code plugin names, without the `@marketplace` part. |
| `detect.sources` | | `owner/repo` sources as recorded by the `skills` CLI lock file. `*` is a wildcard. |
| `detect.roots` | | Folder names under a skills directory that hold the framework's checkout (gstack uses `gstack`). |
| `detect.names` | | Skill names, used only when a skill has no lock entry and is not inside a root. `*` is a wildcard. |
| `detect.hookMarkers` | no | Substrings that identify the framework's hook commands in a settings file. |
| `alwaysLoaded` | no | Skills whose full text the framework injects at session start. Counted in the token estimate. |
| `phases` | no | Phase name → skill names. Printed as the cheat sheet. Every name must also match `detect.names`. |

Run `npm test`. A test checks every manifest in `frames/`.

## Changing the code

- Node 18+, no runtime dependencies, no build step.
- `src/plan.js` holds the switching rules and does no file access. Put rule changes there with a test in `test/cli.test.js`.
- Tests run against a temporary home directory and never touch your real `~/.claude`.
