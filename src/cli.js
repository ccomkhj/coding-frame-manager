import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { makeContext } from './context.js';
import { loadFrames } from './registry.js';
import { scan, summarize } from './scan.js';
import { planSwitch, planReset } from './plan.js';
import { readJson, writeJson, readText } from './fsx.js';

const VERSION = '0.1.0';

const HELP = `frame ${VERSION} — one coding framework at a time

Usage
  frame                     show what is on and what it costs in context
  frame use <name>          turn one framework on and every other one off
  frame use                 apply the framework pinned in .frame
  frame install <name>      install a framework, then turn it on
  frame off                 turn every framework off (plain Claude Code)
  frame reset               undo everything frame changed in this scope
  frame list                frameworks frame knows about
  frame doctor              find leftovers, duplicates and name clashes
  frame statusline          one-line output for the Claude Code status line

Options
  -g, --global              change ~/.claude/settings.json instead of this project
  --install                 with "use": install the framework first if it is missing
  --pin                     with "use": also write .frame so the project remembers
  -n, --dry-run             show the changes without writing anything
  --json                    with status/list: machine-readable output
  --no-color                plain output (NO_COLOR is honoured too)

Switching never installs, moves or deletes anything. frame only flips Claude
Code's own switches (enabledPlugins, skillOverrides) and remembers what they were.
Restart Claude Code, or run /reload-plugins, after switching.`;

function parseArgs(argv) {
  const flags = {};
  const args = [];
  const names = { '-g': 'global', '--global': 'global', '--pin': 'pin', '--install': 'install', '-n': 'dryRun', '--dry-run': 'dryRun', '--json': 'json', '--no-color': 'noColor', '-h': 'help', '--help': 'help', '-v': 'version', '--version': 'version' };
  for (const a of argv) {
    if (names[a]) flags[names[a]] = true;
    else if (a.startsWith('-')) throw new Error(`Unknown option ${a}. Run "frame --help".`);
    else args.push(a);
  }
  return { flags, args };
}

function painter(enabled) {
  const wrap = (code) => (s) => (enabled ? `\u001b[${code}m${s}\u001b[0m` : String(s));
  return { bold: wrap(1), dim: wrap(2), green: wrap(32), yellow: wrap(33), red: wrap(31), cyan: wrap(36) };
}

const short = (ctx, file) => (file.startsWith(ctx.projectRoot + path.sep) ? path.relative(ctx.projectRoot, file) : file.replace(ctx.home, '~'));

const fmtTokens = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

function scopeOf(ctx, flags, found) {
  if (flags.global) return { label: 'global', file: ctx.files.userSettings, settings: found.settings.user, inherited: {} };
  const { user, project } = found.settings;
  return {
    label: 'project',
    file: ctx.files.localSettings,
    settings: found.settings.local,
    inherited: { skillOverrides: { ...user.skillOverrides, ...project.skillOverrides } },
  };
}

function readPin(ctx) {
  return readText(ctx.files.pin)?.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#')) ?? null;
}

function cheatSheet(frame, c) {
  return Object.entries(frame.phases).map(([phase, cmds]) => `  ${c.dim(phase.padEnd(9))}${cmds.map((n) => `/${n}`).join('  ')}`);
}

function findFrame(frames, id) {
  const frame = frames.find((f) => f.id === id) ?? frames.find((f) => f.id.startsWith(id));
  if (!frame) throw new Error(`Unknown framework "${id}". Known: ${frames.map((f) => f.id).join(', ')}.`);
  return frame;
}

function commit(ctx, scope, plan, flags, out) {
  if (flags.dryRun) return void out(...plan.changes.map((line) => `  ${line}`), `Dry run: ${plan.changes.length} changes to ${short(ctx, scope.file)}, nothing written.`);
  if (JSON.stringify(plan.settings) !== JSON.stringify(scope.settings)) writeJson(scope.file, plan.settings);
  const state = readJson(ctx.files.state, { version: 1, scopes: {} });
  if (plan.scopeState) state.scopes[scope.file] = plan.scopeState;
  else delete state.scopes[scope.file];
  writeJson(ctx.files.state, state);
}

const showInstall = (frame) => frame.install.map((cmd) => cmd.join(' '));

/** Run a framework's own install commands. No shell: each command is an argument list from the manifest. */
function runInstall(ctx, frame, flags, out, run) {
  if (!frame.install.length) throw new Error(`${frame.name} has no install commands in its manifest. See ${frame.homepage ?? 'its documentation'}.`);
  for (const cmd of frame.install) {
    out(`$ ${cmd.join(' ')}`);
    if (flags.dryRun) continue;
    const [bin, ...args] = cmd.map((a) => (a.startsWith('~/') ? path.join(ctx.home, a.slice(2)) : a));
    try {
      run(bin, args, { stdio: 'inherit', cwd: ctx.projectRoot, env: { ...process.env, HOME: ctx.home } });
    } catch (e) {
      throw new Error(`"${cmd.join(' ')}" failed (${e.code === 'ENOENT' ? `${bin} is not installed` : `exit ${e.status ?? e.message}`}). Nothing was switched.`);
    }
  }
}

function cmdSwitch(ctx, frames, flags, target, out, c, run) {
  let found = scan(ctx, frames);
  const scope = scopeOf(ctx, flags, found);
  if (target) {
    if (!summarize(target, found).installed) {
      if (!flags.install) {
        out(`${c.red('✘')} ${target.name} is not installed. Nothing changed.`, `  Install and switch in one step:  frame install ${target.id}`);
        return 1;
      }
      runInstall(ctx, target, flags, out, run);
      if (flags.dryRun) return out('Dry run: nothing installed or switched.'), 0;
      found = scan(ctx, frames);
      if (!summarize(target, found).installed) throw new Error(`The install commands ran but frame cannot find ${target.name}. Run "frame doctor".`);
    }
  }
  const scopeState = readJson(ctx.files.state, { scopes: {} }).scopes?.[scope.file];
  const plan = planSwitch({ target: target?.id ?? null, found, settings: scope.settings, scopeState, file: scope.file, inherited: scope.inherited });
  commit(ctx, scope, plan, flags, out);
  if (flags.dryRun) return 0;
  if (flags.pin && target) fs.writeFileSync(ctx.files.pin, `${target.id}\n`);

  found = scan(ctx, frames);
  const all = frames.map((f) => summarize(f, found));
  const stillOn = all.filter((i) => i.state !== 'off' && i.installed && i.frame.id !== target?.id);
  const saved = all.filter((i) => i.frame.id !== target?.id).reduce((n, i) => n + i.tokens - i.liveTokens, 0);
  if (target) {
    const info = all.find((i) => i.frame.id === target.id);
    out(`${c.green('✔')} ${c.bold(target.name)} is on ${c.dim(`(${scope.label})`)}  ≈${fmtTokens(info.liveTokens)} tokens per session`);
    if (info.state !== 'on') plan.warnings.push(`${target.name} is only partly on; another settings file overrides this one. Run "frame doctor".`);
    out(...cheatSheet(target, c));
  } else {
    out(`${c.green('✔')} All frameworks are off ${c.dim(`(${scope.label})`)}`);
  }
  if (saved > 0) out(c.dim(`  Kept out of context: ≈${fmtTokens(saved)} tokens per session.`));
  for (const i of stillOn) plan.warnings.push(`${i.frame.name} is still ${i.state}; a higher-priority settings file overrides this scope.`);
  for (const w of plan.warnings) out(`${c.yellow('!')} ${w}`);
  if (plan.changes.length) out(c.dim(`  ${plan.changes.length} settings changed in ${short(ctx, scope.file)}. Restart Claude Code or run /reload-plugins to apply.`));
  else out(c.dim('  Already set; nothing to change.'));
  return 0;
}

function cmdReset(ctx, frames, flags, out, c) {
  const found = scan(ctx, frames);
  const scope = scopeOf(ctx, flags, found);
  const scopeState = readJson(ctx.files.state, { scopes: {} }).scopes?.[scope.file];
  if (!scopeState) return out(`Nothing to reset: frame has not changed ${short(ctx, scope.file)}.`), 0;
  const plan = planReset({ settings: scope.settings, scopeState });
  commit(ctx, scope, plan, flags, out);
  if (!flags.dryRun) out(`${c.green('✔')} Restored ${short(ctx, scope.file)} to how it was before frame.`);
  return 0;
}

const STATE_LABEL = { on: 'on', partial: 'partial', off: 'off', missing: 'not installed' };

function cmdStatus(ctx, frames, flags, out, c, { all = false } = {}) {
  const found = scan(ctx, frames);
  const infos = frames.map((f) => summarize(f, found));
  const pin = readPin(ctx);
  if (flags.json) {
    out(JSON.stringify({
      pinned: pin,
      frames: infos.map((i) => ({ id: i.frame.id, name: i.frame.name, state: i.state, skills: i.skillCount, tokens: i.tokens, liveTokens: i.liveTokens, plugins: i.plugins.map((p) => p.id), hooks: i.hooks.length })),
    }, null, 2));
    return 0;
  }
  const shown = all ? infos : infos.filter((i) => i.installed);
  if (!shown.length) {
    out('No known framework is installed here. Run "frame list" to see what frame supports.');
    return 0;
  }
  const colour = { on: c.green, partial: c.yellow, off: c.dim, missing: c.dim };
  const width = Math.max(...shown.map((i) => i.frame.id.length));
  for (const i of shown) {
    const mark = i.state === 'on' ? c.green('●') : i.state === 'partial' ? c.yellow('◐') : c.dim('○');
    const cost = i.installed ? `${String(i.skillCount).padStart(3)} skills  ≈${fmtTokens(i.state === 'off' ? i.tokens : i.liveTokens).padStart(5)} tokens${i.state === 'off' ? ' if on' : ''}` : '';
    out(`${mark} ${c.bold(i.frame.id.padEnd(width))}  ${colour[i.state](STATE_LABEL[i.state].padEnd(13))} ${cost}`);
    if (all) out(c.dim(`    ${i.frame.summary ?? ''}`), ...(i.installed ? [] : [c.dim(`    install: frame install ${i.frame.id}`)]));
  }
  if (all) return 0;
  const live = infos.filter((i) => i.state === 'on' || i.state === 'partial');
  out('');
  if (live.length === 0) out('No framework is on. Turn one on with "frame use <name>".');
  else if (live.length === 1) out(`${c.bold(live[0].frame.name)} loads ≈${fmtTokens(live[0].liveTokens)} tokens into every session.`, ...cheatSheet(live[0].frame, c));
  else {
    const total = live.reduce((n, i) => n + i.liveTokens, 0);
    out(`${c.yellow('!')} ${live.length} frameworks are on at once, loading ≈${fmtTokens(total)} tokens into every session.`, `  Pick one: frame use <${live.map((i) => i.frame.id).join('|')}>`);
  }
  if (pin) out(c.dim(`Pinned by .frame: ${pin}`));
  return 0;
}

function cmdDoctor(ctx, frames, flags, out, c) {
  const found = scan(ctx, frames);
  const infos = frames.map((f) => summarize(f, found));
  const problems = [];
  const live = infos.filter((i) => i.state === 'on' || i.state === 'partial');
  if (live.length > 1) problems.push(`${live.length} frameworks are on at once (${live.map((i) => i.frame.id).join(', ')}). Run "frame use <name>".`);
  for (const i of infos) {
    if (i.state === 'partial') problems.push(`${i.frame.id} is only partly on. Run "frame use ${i.frame.id}" or "frame off".`);
    const loose = i.skills.filter((s) => s.frames.length === 1);
    const shipped = new Set(i.plugins.flatMap((p) => p.skills.map((s) => s.name)));
    if (loose.some((s) => shipped.has(s.name))) problems.push(`${i.frame.id} is installed twice: as plugin ${i.plugins[0].id} and as ${loose.length} loose skills. The same skills show up twice; remove one install.`);
    if (i.plugins.length > 1) problems.push(`${i.frame.id} is installed as ${i.plugins.length} plugins (${i.plugins.map((p) => p.id).join(', ')}). Keep one.`);
    if (i.state === 'off' || i.state === 'missing') {
      for (const h of i.hooks) problems.push(`${i.frame.id} is off but its ${h.event} hook in ${h.file} still runs. "frame use <name> --global" parks it.`);
    }
  }
  for (const s of found.skills.filter((s) => s.frames.length > 1)) {
    problems.push(`Skill "${s.name}" (${s.scope}) could belong to ${s.frames.join(' or ')}; frame cannot tell which. It stays on when either is active.`);
  }
  const names = new Map();
  for (const s of found.skills) names.set(s.name, [...(names.get(s.name) ?? []), s.scope]);
  for (const [name, scopes] of names) if (scopes.length > 1) problems.push(`Skill "${name}" exists in both ${scopes.join(' and ')} skills; the user copy wins.`);
  const pin = readPin(ctx);
  if (pin && !frames.some((f) => f.id === pin)) problems.push(`.frame pins "${pin}", which frame does not know.`);
  else if (pin && !(live.length === 1 && live[0].frame.id === pin)) problems.push(`.frame pins "${pin}" but it is not the only framework on. Run "frame use".`);

  if (!problems.length) return out(`${c.green('✔')} No problems found.`), 0;
  for (const p of problems) out(`${c.yellow('!')} ${p}`);
  return 1;
}

function cmdStatusline(ctx, frames, out) {
  const found = scan(ctx, frames);
  const live = frames.map((f) => summarize(f, found)).filter((i) => i.state === 'on' || i.state === 'partial');
  out(live.length ? `⬢ ${live.map((i) => i.frame.id).join('+')} ≈${fmtTokens(live.reduce((n, i) => n + i.liveTokens, 0))}` : '⬡ no frame');
  return 0;
}

/** @returns exit code */
export async function main(argv, { cwd, home, env = process.env, out: write = console.log, err = console.error, run = execFileSync } = {}) {
  const out = (...lines) => write(lines.join('\n'));
  try {
    const { flags, args } = parseArgs(argv);
    const c = painter(!flags.noColor && !env.NO_COLOR && !flags.json && process.stdout.isTTY);
    if (flags.help || args[0] === 'help') return out(HELP), 0;
    if (flags.version) return out(VERSION), 0;
    const ctx = makeContext({ cwd, home, env });
    const frames = loadFrames(ctx);
    const [cmd = 'status', name] = args;
    switch (cmd) {
      case 'use': {
        const id = name ?? readPin(ctx);
        if (!id) throw new Error(`Which framework? frame use <${frames.map((f) => f.id).join('|')}>  (or pin one in .frame)`);
        return cmdSwitch(ctx, frames, flags, findFrame(frames, id), out, c, run);
      }
      case 'install': {
        if (!name) throw new Error(`Which framework? frame install <${frames.map((f) => f.id).join('|')}>`);
        return cmdSwitch(ctx, frames, { ...flags, install: true }, findFrame(frames, name), out, c, run);
      }
      case 'off':
        return cmdSwitch(ctx, frames, flags, null, out, c, run);
      case 'reset':
        return cmdReset(ctx, frames, flags, out, c);
      case 'status':
        return cmdStatus(ctx, frames, flags, out, c);
      case 'list':
      case 'ls':
        return cmdStatus(ctx, frames, flags, out, c, { all: true });
      case 'doctor':
        return cmdDoctor(ctx, frames, flags, out, c);
      case 'statusline':
        return cmdStatusline(ctx, frames, out);
      default:
        // `frame superpowers` is what people type first; let it work.
        if (frames.some((f) => f.id === cmd)) return cmdSwitch(ctx, frames, flags, findFrame(frames, cmd), out, c, run);
        throw new Error(`Unknown command "${cmd}". Run "frame --help".`);
    }
  } catch (e) {
    err(`frame: ${e.message}`);
    return 2;
  }
}
