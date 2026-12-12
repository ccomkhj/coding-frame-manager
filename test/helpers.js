import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/cli.js';

/** A throwaway home + project, so tests never touch the real ~/.claude. */
export function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'frame-test-'));
  const home = path.join(root, 'home');
  const proj = path.join(root, 'proj');
  fs.mkdirSync(path.join(proj, '.git'), { recursive: true });
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  const box = {
    root,
    home,
    proj,
    path: (...p) => path.join(root, ...p),
    write(rel, content) {
      const file = path.join(root, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
      return file;
    },
    json: (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')),
    exists: (rel) => fs.existsSync(path.join(root, rel)),
    skill(rel, name, { description = `Use when doing ${name}.`, body = 'Body.', extra = '' } = {}) {
      return box.write(`${rel}/${name}/SKILL.md`, `---\nname: ${name}\ndescription: ${description}\n${extra}---\n${body}\n`);
    },
    /** Register a plugin the way Claude Code does, with skills on disk. */
    plugin(id, skills) {
      const installPath = path.join(home, '.claude', 'plugins', 'cache', id.replace('@', '_'));
      for (const s of skills) box.skill(path.relative(root, path.join(installPath, 'skills')), s);
      const file = 'home/.claude/plugins/installed_plugins.json';
      const reg = box.exists(file) ? box.json(file) : { version: 2, plugins: {} };
      reg.plugins[id] = [{ scope: 'user', installPath }];
      box.write(file, reg);
    },
    ran: [],
    /** Stand-in for execFileSync; tests set this to fake what an installer leaves on disk. */
    onRun: () => {},
    async run(...argv) {
      const lines = [];
      const run = (bin, args) => (box.ran.push([bin, ...args]), box.onRun(bin, args));
      const code = await main([...argv, '--no-color'], { cwd: proj, home, env: {}, run, out: (l) => lines.push(l), err: (l) => lines.push(l) });
      return { code, text: lines.join('\n') };
    },
  };
  return box;
}
