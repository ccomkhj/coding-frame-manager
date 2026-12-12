import fs from 'node:fs';
import path from 'node:path';

/** Read a JSON file. Missing file → fallback. Invalid JSON → throws, so we never overwrite a file we could not read. */
export function readJson(file, fallback = {}) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return structuredClone(fallback);
    throw err;
  }
  if (!text.trim()) return structuredClone(fallback);
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${file} is not valid JSON (${err.message}). Fix it and run frame again.`);
  }
}

/** Write JSON atomically: a crash mid-write must not leave a truncated settings file. */
export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.frame-tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

/** Glob with `*` only, case-insensitive. */
export function globMatch(pattern, value) {
  const re = pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${re}$`, 'i').test(value);
}

export const matchesAny = (patterns, value) => (patterns ?? []).some((p) => globMatch(p, value));

export function listDirs(dir) {
  try {
    return fs.readdirSync(dir).filter((name) => {
      try {
        return fs.statSync(path.join(dir, name)).isDirectory();
      } catch {
        return false; // dangling symlink
      }
    });
  } catch {
    return [];
  }
}

export function realpath(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

export function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}
