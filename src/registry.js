import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson } from './fsx.js';

const BUILTIN_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frames');

function loadDir(dir) {
  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  } catch {
    return [];
  }
  return files.map((f) => validate(readJson(path.join(dir, f)), path.join(dir, f)));
}

export function validate(frame, file) {
  const fail = (msg) => {
    throw new Error(`Invalid frame manifest ${file}: ${msg}`);
  };
  if (!/^[a-z0-9][a-z0-9-]*$/.test(frame.id ?? '')) fail('"id" must be lowercase letters, digits and dashes');
  if (!frame.name) fail('"name" is required');
  const d = frame.detect ?? {};
  if (![d.plugins, d.sources, d.roots, d.names].some((list) => list?.length)) {
    fail('"detect" needs at least one of plugins, sources, roots, names');
  }
  for (const key of ['plugins', 'sources', 'roots', 'names', 'hookMarkers']) {
    if (d[key] !== undefined && !(Array.isArray(d[key]) && d[key].every((s) => typeof s === 'string' && s))) {
      fail(`"detect.${key}" must be a list of non-empty strings`);
    }
  }
  const install = frame.install ?? [];
  if (!(Array.isArray(install) && install.every((cmd) => Array.isArray(cmd) && cmd.length && cmd.every((a) => typeof a === 'string')))) {
    fail('"install" must be a list of commands, each a list of strings, e.g. [["claude", "plugin", "install", "x@y"]]');
  }
  return { phases: {}, alwaysLoaded: [], ...frame, install, detect: d };
}

/** Built-in manifests, overridden or extended by ~/.claude/frame/frames/*.json. */
export function loadFrames(ctx) {
  const byId = new Map();
  for (const frame of [...loadDir(BUILTIN_DIR), ...loadDir(ctx.files.userFrames)]) byId.set(frame.id, frame);
  return [...byId.values()];
}
