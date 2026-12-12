import path from 'node:path';
import fs from 'node:fs';
import { readText } from './fsx.js';

const LISTING_CAP = 1536; // Claude Code truncates description + when_to_use at this length in the skill listing.

/** Minimal frontmatter reader: top-level scalar keys, including folded/literal blocks and indented continuations. */
export function parseSkill(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text ?? '');
  if (!m) return { meta: {}, body: text ?? '' };
  const meta = {};
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const top = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (top) {
      key = top[1];
      const v = top[2].trim();
      meta[key] = /^[>|][+-]?$/.test(v) ? '' : v.replace(/^(["'])(.*)\1$/, '$2');
    } else if (key && /^\s+\S/.test(line)) {
      meta[key] = `${meta[key]} ${line.trim()}`.trim();
    }
  }
  return { meta, body: text.slice(m[0].length) };
}

const ENTRY_OVERHEAD = 12; // tokens of list formatting per skill; calibrated against `claude plugin details`

const truthy = (v) => /^(true|yes|on|1)$/i.test(String(v ?? ''));
const tokens = (chars) => Math.ceil(chars / 4);

/** Read one skill directory. Returns null when it has no SKILL.md. */
export function readSkill(dir) {
  const text = readText(path.join(dir, 'SKILL.md'));
  if (text === null) return null;
  const { meta, body } = parseSkill(text);
  const name = meta.name || path.basename(dir);
  const listed = !truthy(meta['disable-model-invocation']);
  const blurb = `${meta.description ?? ''} ${meta.when_to_use ?? ''}`.trim().slice(0, LISTING_CAP);
  return {
    name,
    dirName: path.basename(dir),
    dir,
    // What sits in context every session just because the skill is installed.
    listingTokens: listed ? tokens(name.length + blurb.length) + ENTRY_OVERHEAD : 0,
    bodyTokens: tokens(body.length),
  };
}

/** Every skill directory under `root`, a few levels deep (plugins nest skills by category). */
export function findSkills(root, depth = 4) {
  const out = [];
  const walk = (dir, left) => {
    const skill = readSkill(dir);
    if (skill) return void out.push(skill);
    if (left === 0) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory() && e.name !== 'node_modules' && !e.name.startsWith('.')) walk(path.join(dir, e.name), left - 1);
    }
  };
  walk(root, depth);
  return out;
}
