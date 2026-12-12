import test from 'node:test';
import assert from 'node:assert/strict';
import { sandbox } from './helpers.js';

const LOCAL = 'proj/.claude/settings.local.json';
const USER = 'home/.claude/settings.json';

/** Superpowers as a plugin, Matt Pocock's skills via the skills CLI, pstack by name only. */
function threeFrames() {
  const box = sandbox();
  box.plugin('superpowers@claude-plugins-official', ['brainstorming', 'writing-plans', 'using-superpowers']);
  box.skill('proj/.claude/skills', 'grill-me');
  box.skill('proj/.claude/skills', 'tdd');
  box.write('proj/skills-lock.json', { version: 2, skills: { 'grill-me': { source: 'mattpocock/skills' }, tdd: { source: 'mattpocock/skills' } } });
  box.skill('home/.claude/skills', 'poteto-mode');
  box.skill('home/.claude/skills', 'principle-fix-root-causes');
  box.skill('home/.claude/skills', 'my-own-skill');
  return box;
}

test('use turns one framework on and the others off', async () => {
  const box = threeFrames();
  const { code, text } = await box.run('use', 'superpowers');
  assert.equal(code, 0, text);
  const s = box.json(LOCAL);
  assert.equal(s.enabledPlugins['superpowers@claude-plugins-official'], true);
  assert.deepEqual(s.skillOverrides, { 'grill-me': 'off', tdd: 'off', 'poteto-mode': 'off', 'principle-fix-root-causes': 'off' });
  assert.match(text, /Superpowers is on/);
  assert.match(text, /\/brainstorming/);
});

test('switching again flips everything and leaves unrelated skills alone', async () => {
  const box = threeFrames();
  await box.run('use', 'superpowers');
  await box.run('use', 'mattpocock');
  const s = box.json(LOCAL);
  assert.equal(s.enabledPlugins['superpowers@claude-plugins-official'], false);
  assert.deepEqual(s.skillOverrides, { 'poteto-mode': 'off', 'principle-fix-root-causes': 'off' });
  assert.ok(!('my-own-skill' in s.skillOverrides));
});

test('the lock file decides who owns an ambiguous name like tdd', async () => {
  const box = threeFrames();
  await box.run('use', 'pstack'); // pstack also lists a skill called tdd
  assert.equal(box.json(LOCAL).skillOverrides.tdd, 'off');
});

test('off disables everything; reset restores the exact previous file', async () => {
  const box = threeFrames();
  const before = { permissions: { allow: ['Bash(ls:*)'] }, skillOverrides: { tdd: 'name-only' }, enabledPlugins: { 'other@x': true } };
  box.write(LOCAL, before);
  await box.run('use', 'superpowers');
  await box.run('off');
  const off = box.json(LOCAL);
  assert.equal(off.enabledPlugins['superpowers@claude-plugins-official'], false);
  assert.equal(off.skillOverrides.tdd, 'off');
  assert.equal(off.enabledPlugins['other@x'], true);
  await box.run('use', 'mattpocock');
  assert.equal(box.json(LOCAL).skillOverrides.tdd, 'name-only', "the user's own override comes back");
  const { text } = await box.run('reset');
  assert.match(text, /Restored/);
  assert.deepEqual(box.json(LOCAL), before);
  assert.deepEqual(box.json('home/.claude/frame/state.json').scopes, {});
});

test('use refuses a framework that is not installed and changes nothing', async () => {
  const box = threeFrames();
  const { code, text } = await box.run('use', 'gstack');
  assert.equal(code, 1);
  assert.match(text, /not installed/);
  assert.match(text, /frame install gstack/);
  assert.deepEqual(box.ran, []);
  assert.ok(!box.exists(LOCAL));
});

test('dry run writes nothing', async () => {
  const box = threeFrames();
  const { text } = await box.run('use', 'superpowers', '--dry-run');
  assert.match(text, /disable skill grill-me/);
  assert.ok(!box.exists(LOCAL));
  assert.ok(!box.exists('home/.claude/frame/state.json'));
});

test('project scope overrides a global switch', async () => {
  const box = threeFrames();
  await box.run('use', 'superpowers', '--global');
  assert.equal(box.json(USER).skillOverrides['grill-me'], 'off');
  const { text } = await box.run('use', 'mattpocock');
  assert.equal(box.json(LOCAL).skillOverrides['grill-me'], 'on');
  assert.equal(box.json(LOCAL).enabledPlugins['superpowers@claude-plugins-official'], false);
  assert.doesNotMatch(text, /partly on/);
});

test('gstack is recognised by where its skills live, and its hooks are parked globally', async () => {
  const box = threeFrames();
  const fs = await import('node:fs');
  box.skill('home/.claude/skills/gstack', 'review');
  fs.mkdirSync(box.path('home/.claude/skills/review'));
  fs.symlinkSync(box.path('home/.claude/skills/gstack/review/SKILL.md'), box.path('home/.claude/skills/review/SKILL.md'));
  const guard = { type: 'command', command: '~/.claude/skills/gstack/bin/gstack-guard' };
  const mine = { type: 'command', command: 'echo mine' };
  box.write(USER, { hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [guard, mine] }], Stop: [{ hooks: [{ type: 'command', command: '~/.claude/skills/gstack/bin/timeline' }] }] } });
  const original = box.json(USER);

  const local = await box.run('use', 'superpowers');
  assert.match(local.text, /stays active; run with --global/);
  assert.equal(box.json(LOCAL).skillOverrides.review, 'off');

  await box.run('use', 'superpowers', '--global');
  assert.deepEqual(box.json(USER).hooks, { PreToolUse: [{ matcher: 'Bash', hooks: [mine] }] });

  await box.run('use', 'gstack', '--global');
  const back = box.json(USER);
  assert.deepEqual(back.hooks.PreToolUse[0].hooks.map((h) => h.command).sort(), [guard.command, mine.command].sort());
  assert.equal(back.hooks.Stop.length, 1);

  await box.run('use', 'superpowers', '--global');
  await box.run('reset', '--global');
  const reset = box.json(USER);
  assert.deepEqual(reset.hooks.Stop, original.hooks.Stop);
  assert.equal(reset.hooks.PreToolUse[0].hooks.length, 2);
  assert.equal(reset.skillOverrides, undefined);
});

test('status reports cost, and warns when several frameworks are on', async () => {
  const box = threeFrames();
  let { text } = await box.run();
  assert.match(text, /3 frameworks are on at once/);
  await box.run('use', 'superpowers');
  ({ text } = await box.run('status'));
  assert.match(text, /superpowers\s+on/);
  assert.match(text, /mattpocock\s+off/);
  assert.match(text, /tokens into every session/);
  const json = JSON.parse((await box.run('status', '--json')).text);
  assert.equal(json.frames.find((f) => f.id === 'superpowers').state, 'on');
  assert.ok(json.frames.find((f) => f.id === 'superpowers').liveTokens > 0);
});

test('pin: use --pin writes .frame and a bare use applies it', async () => {
  const box = threeFrames();
  await box.run('use', 'mattpocock', '--pin');
  assert.equal((await import('node:fs')).readFileSync(box.path('proj/.frame'), 'utf8'), 'mattpocock\n');
  await box.run('off');
  const { text } = await box.run('use');
  assert.match(text, /Matt Pocock's skills is on/);
});

test('doctor flags double installs and passes a clean setup', async () => {
  const box = threeFrames();
  await box.run('use', 'superpowers');
  assert.equal((await box.run('doctor')).code, 0);
  box.plugin('mattpocock-skills@claude-plugins-official', ['grill-me']);
  const { code, text } = await box.run('doctor');
  assert.equal(code, 1);
  assert.match(text, /installed twice/);
});

test('custom manifests in ~/.claude/frame/frames are picked up', async () => {
  const box = threeFrames();
  box.write('home/.claude/frame/frames/mine.json', { id: 'mine', name: 'Mine', detect: { names: ['my-own-skill'] } });
  await box.run('use', 'mine');
  const s = box.json(LOCAL);
  assert.ok(!('my-own-skill' in s.skillOverrides));
  assert.equal(s.skillOverrides['grill-me'], 'off');
});

test('a broken settings file is reported, never overwritten', async () => {
  const box = threeFrames();
  box.write(LOCAL, '{ not json');
  const { code, text } = await box.run('use', 'superpowers');
  assert.equal(code, 2);
  assert.match(text, /not valid JSON/);
  assert.equal((await import('node:fs')).readFileSync(box.path(LOCAL), 'utf8'), '{ not json');
});

test('install runs the manifest commands, then switches in the same step', async () => {
  const box = sandbox();
  box.skill('home/.claude/skills', 'poteto-mode');
  box.onRun = (bin, args) => {
    if (args.join(' ') === 'plugin install superpowers@claude-plugins-official') box.plugin('superpowers@claude-plugins-official', ['brainstorming']);
  };
  const { code, text } = await box.run('install', 'superpowers');
  assert.equal(code, 0, text);
  assert.deepEqual(box.ran, [['claude', 'plugin', 'install', 'superpowers@claude-plugins-official']]);
  assert.match(text, /Superpowers is on/);
  assert.equal(box.json(LOCAL).skillOverrides['poteto-mode'], 'off');
});

test('install expands ~ and reports a failed command without switching', async () => {
  const box = sandbox();
  box.skill('home/.claude/skills', 'poteto-mode');
  box.onRun = () => {
    throw Object.assign(new Error('boom'), { status: 1 });
  };
  const { code, text } = await box.run('use', 'gstack', '--install');
  assert.equal(code, 2);
  assert.match(text, /failed \(exit 1\)\. Nothing was switched/);
  assert.equal(box.ran[0].at(-1), box.path('home/.claude/skills/gstack'));
  assert.ok(!box.exists(LOCAL));
});

test('doctor does not call gstack a double install when its plugin is only the installer', async () => {
  const box = sandbox();
  box.plugin('gstack@gstack', []);
  box.skill('home/.claude/skills', 'office-hours');
  await box.run('use', 'gstack');
  const { code, text } = await box.run('doctor');
  assert.equal(code, 0, text);
});
