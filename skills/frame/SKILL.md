---
name: frame
description: Switch which coding framework (Superpowers, gstack, pstack, Matt Pocock's skills) is active in this project, or show which one is on.
argument-hint: "[use <name> | off | reset | list | doctor]"
disable-model-invocation: true
allowed-tools: Bash(node *)
---

Run this command and show its output to the user unchanged:

```bash
node "${CLAUDE_SKILL_DIR}/../../bin/frame.js" --no-color $ARGUMENTS
```

If the command changed settings, tell the user to run `/reload-plugins` (or restart Claude Code) so the switch takes effect. Do not edit any settings file yourself.
