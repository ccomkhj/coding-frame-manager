import path from 'node:path';
import { readJson, listDirs, realpath, matchesAny } from './fsx.js';
import { readSkill, findSkills } from './skillfile.js';

const pluginName = (id) => id.split('@')[0];

/** Later settings files win, as in Claude Code: user < project < local. */
export function readSettings(ctx) {
  const user = readJson(ctx.files.userSettings);
  const project = readJson(ctx.files.projectSettings);
  const local = readJson(ctx.files.localSettings);
  const merged = (key) => ({ ...user[key], ...project[key], ...local[key] });
  return { user, project, local, enabledPlugins: merged('enabledPlugins'), skillOverrides: merged('skillOverrides') };
}

function scanPlugins(ctx, frames, settings) {
  const installed = readJson(ctx.files.installedPlugins).plugins ?? {};
  const ids = new Set([...Object.keys(installed), ...Object.keys(settings.enabledPlugins)]);
  const plugins = [];
  for (const id of ids) {
    const frame = frames.find((f) => matchesAny(f.detect.plugins, pluginName(id)));
    if (!frame) continue;
    const entry = [].concat(installed[id] ?? [])[0];
    plugins.push({ id, frame: frame.id, installPath: entry?.installPath ?? null, enabled: settings.enabledPlugins[id] !== false });
  }
  return plugins;
}

/**
 * Which frames does a loose skill belong to?
 * Proof beats guesswork: the `skills` CLI lock file and the on-disk location are trusted first;
 * the manifest's name list is only a fallback, and may name several frames (e.g. `tdd`).
 */
function attribute(skill, frames) {
  const strong = frames.filter(
    (f) =>
      (skill.source && matchesAny(f.detect.sources, skill.source)) ||
      (f.detect.roots ?? []).some((root) => `${skill.real}/`.includes(`/skills/${root}/`)),
  );
  if (strong.length) return strong.map((f) => f.id);
  return frames.filter((f) => matchesAny(f.detect.names, skill.name) || matchesAny(f.detect.names, skill.dirName)).map((f) => f.id);
}

function scanSkills(ctx, frames, settings) {
  const places = [
    { scope: 'user', dir: ctx.files.userSkills, lock: ctx.files.userSkillLock },
    { scope: 'project', dir: ctx.files.projectSkills, lock: ctx.files.projectSkillLock },
  ];
  const skills = [];
  for (const { scope, dir, lock } of places) {
    const sources = readJson(lock).skills ?? {};
    for (const dirName of listDirs(dir)) {
      if (dirName === 'synced') continue; // claude.ai-synced skills are not ours to touch
      const info = readSkill(path.join(dir, dirName));
      if (!info) continue;
      const skill = {
        ...info,
        scope,
        source: sources[dirName]?.source ?? sources[info.name]?.source ?? null,
        // gstack installs real folders whose SKILL.md links back into its checkout.
        real: path.dirname(realpath(path.join(dir, dirName, 'SKILL.md'))),
      };
      skill.frames = attribute(skill, frames);
      if (!skill.frames.length) continue;
      skill.enabled = settings.skillOverrides[skill.name] !== 'off';
      skills.push(skill);
    }
  }
  return skills;
}

function scanHooks(file, json, frames) {
  const hooks = [];
  for (const [event, groups] of Object.entries(json.hooks ?? {})) {
    for (const group of Array.isArray(groups) ? groups : []) {
      for (const hook of group.hooks ?? []) {
        const text = hook.command ?? '';
        const frame = frames.find((f) => (f.detect.hookMarkers ?? []).some((m) => text.includes(m)));
        if (frame) hooks.push({ file, event, matcher: group.matcher ?? null, hook, frame: frame.id });
      }
    }
  }
  return hooks;
}

/** Skills a plugin ships, read from its install directory. */
function pluginSkills(installPath) {
  if (!installPath) return [];
  const manifest = readJson(path.join(installPath, '.claude-plugin', 'plugin.json'));
  const listed = Array.isArray(manifest.skills) ? manifest.skills : null;
  if (listed) return listed.map((p) => readSkill(path.resolve(installPath, p))).filter(Boolean);
  return findSkills(path.join(installPath, typeof manifest.skills === 'string' ? manifest.skills : 'skills'));
}

/** Everything frame needs to know about this machine and project, gathered once. */
export function scan(ctx, frames) {
  const settings = readSettings(ctx);
  const plugins = scanPlugins(ctx, frames, settings).map((p) => ({ ...p, skills: pluginSkills(p.installPath) }));
  const skills = scanSkills(ctx, frames, settings);
  const hooks = [
    ...scanHooks(ctx.files.userSettings, settings.user, frames),
    ...scanHooks(ctx.files.projectSettings, settings.project, frames),
    ...scanHooks(ctx.files.localSettings, settings.local, frames),
  ];
  return { settings, plugins, skills, hooks };
}

/** Per-frame view of a scan: is it installed, is it on, what does it cost. */
export function summarize(frame, found) {
  const plugins = found.plugins.filter((p) => p.frame === frame.id);
  const skills = found.skills.filter((s) => s.frames.includes(frame.id));
  const hooks = found.hooks.filter((h) => h.frame === frame.id);
  const parts = [...plugins.map((p) => p.enabled), ...skills.map((s) => s.enabled)];
  const installed = parts.length > 0;
  const state = !installed ? 'missing' : parts.every(Boolean) ? 'on' : parts.some(Boolean) ? 'partial' : 'off';

  const live = [...plugins.filter((p) => p.enabled).flatMap((p) => p.skills), ...skills.filter((s) => s.enabled)];
  const all = [...plugins.flatMap((p) => p.skills), ...skills];
  const cost = (list) =>
    list.reduce((sum, s) => sum + s.listingTokens + (frame.alwaysLoaded.includes(s.name) ? s.bodyTokens : 0), 0);
  return { frame, plugins, skills, hooks, installed, state, skillCount: all.length, tokens: cost(all), liveTokens: cost(live) };
}
