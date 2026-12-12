/**
 * Pure switching logic: (what is installed, what the settings file says, what we saved) → new settings + new saved state.
 * No file access here, so every rule below is unit-tested directly.
 */

const ABSENT = null; // marker in saved state: "this key did not exist before frame touched it"

function setKey(settings, saved, section, key, value) {
  const before = settings[section]?.[key];
  if (before === value) return false;
  saved[section] ??= {};
  // Remember only the value from before frame's first change, so `reset` restores the user's own setup.
  if (!(key in saved[section])) saved[section][key] = before === undefined ? ABSENT : before;
  settings[section] ??= {};
  if (value === undefined) delete settings[section][key];
  else settings[section][key] = value;
  if (!Object.keys(settings[section]).length) delete settings[section];
  return true;
}

const hookKey = (h) => `${h.event}\u0000${h.matcher ?? ''}\u0000${JSON.stringify(h.hook)}`;

function removeHook(settings, { event, matcher, hook }) {
  const groups = settings.hooks?.[event] ?? [];
  for (const group of groups) {
    if ((group.matcher ?? null) !== matcher) continue;
    const i = (group.hooks ?? []).findIndex((h) => JSON.stringify(h) === JSON.stringify(hook));
    if (i === -1) continue;
    group.hooks.splice(i, 1);
    break;
  }
  settings.hooks[event] = groups.filter((g) => g.hooks?.length);
  if (!settings.hooks[event].length) delete settings.hooks[event];
  if (!Object.keys(settings.hooks).length) delete settings.hooks;
}

function addHook(settings, { event, matcher, hook }) {
  settings.hooks ??= {};
  const groups = (settings.hooks[event] ??= []);
  let group = groups.find((g) => (g.matcher ?? null) === matcher);
  if (!group) groups.push((group = matcher === null ? { hooks: [] } : { matcher, hooks: [] }));
  if (!group.hooks.some((h) => JSON.stringify(h) === JSON.stringify(hook))) group.hooks.push(hook);
}

/**
 * @param target frame id to switch on, or null for "all frameworks off"
 * @param file      the settings file being edited; hooks can only be parked when they live in this same file
 * @param inherited skillOverrides from lower-precedence settings files
 */
export function planSwitch({ target, found, settings, scopeState, file, inherited = {} }) {
  const next = structuredClone(settings);
  const saved = structuredClone(scopeState?.saved ?? {});
  const stashed = structuredClone(scopeState?.stashedHooks ?? []);
  const changes = [];
  const warnings = [];

  for (const plugin of found.plugins) {
    const on = plugin.frame === target;
    if (setKey(next, saved, 'enabledPlugins', plugin.id, on)) changes.push(`${on ? 'enable ' : 'disable'} plugin ${plugin.id}`);
  }

  for (const skill of found.skills) {
    const on = skill.frames.includes(target);
    const current = next.skillOverrides?.[skill.name];
    let value = 'off';
    if (on) {
      // Undo our own "off" by putting back what was there before, then make sure no other settings file still hides it.
      value = current === 'off' ? (saved.skillOverrides?.[skill.name] ?? undefined) : current;
      if ((value ?? inherited.skillOverrides?.[skill.name]) === 'off') value = 'on';
    }
    if (setKey(next, saved, 'skillOverrides', skill.name, value)) changes.push(`${on ? 'enable ' : 'disable'} skill ${skill.name}`);
  }

  // Hooks have no off switch in Claude Code, so an inactive frame's hooks are parked in frame's state file.
  for (const h of found.hooks) {
    if (h.frame === target) continue;
    if (h.file !== file) {
      warnings.push(`${h.frame} hook (${h.event}) in ${h.file} stays active; run with --global to park it`);
      continue;
    }
    removeHook(next, h);
    stashed.push({ frame: h.frame, event: h.event, matcher: h.matcher, hook: h.hook });
    changes.push(`park    hook ${h.frame} ${h.event}`);
  }
  const keep = [];
  const seen = new Set();
  for (const h of stashed) {
    if (seen.has(hookKey(h))) continue;
    seen.add(hookKey(h));
    if (h.frame === target) {
      addHook(next, h);
      changes.push(`restore hook ${h.frame} ${h.event}`);
    } else keep.push(h);
  }

  return { settings: next, scopeState: { active: target, saved, stashedHooks: keep }, changes, warnings };
}

/** Undo everything frame ever did to this settings file. */
export function planReset({ settings, scopeState }) {
  const next = structuredClone(settings);
  const changes = [];
  for (const [section, keys] of Object.entries(scopeState?.saved ?? {})) {
    for (const [key, before] of Object.entries(keys)) {
      next[section] ??= {};
      if (before === ABSENT) delete next[section][key];
      else next[section][key] = before;
      if (!Object.keys(next[section]).length) delete next[section];
      changes.push(`restore ${section}.${key}`);
    }
  }
  for (const h of scopeState?.stashedHooks ?? []) {
    addHook(next, h);
    changes.push(`restore hook ${h.frame} ${h.event}`);
  }
  return { settings: next, scopeState: null, changes, warnings: [] };
}
