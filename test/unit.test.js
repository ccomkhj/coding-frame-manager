import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSkill } from '../src/skillfile.js';
import { globMatch } from '../src/fsx.js';
import { validate } from '../src/registry.js';

test('frontmatter: quoted, folded and continued values', () => {
  const { meta, body } = parseSkill('---\nname: "x"\ndescription: >\n  first line\n  second line\nwhen_to_use: a\n  b\ndisable-model-invocation: true\n---\nBody');
  assert.deepEqual(meta, { name: 'x', description: 'first line second line', when_to_use: 'a b', 'disable-model-invocation': 'true' });
  assert.equal(body, 'Body');
  assert.deepEqual(parseSkill('no frontmatter').meta, {});
});

test('glob', () => {
  assert.ok(globMatch('principle-*', 'principle-fix-root-causes'));
  assert.ok(globMatch('*/pstack', 'backnotprop/pstack'));
  assert.ok(!globMatch('how', 'show'));
  assert.ok(!globMatch('a.b', 'axb'));
});

test('every built-in manifest is valid and its phase commands are skills it claims', () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'frames');
  for (const file of fs.readdirSync(dir)) {
    const frame = validate(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')), file);
    assert.equal(`${frame.id}.json`, file);
    for (const cmd of Object.values(frame.phases).flat()) {
      assert.ok(frame.detect.names.some((n) => globMatch(n, cmd)), `${file}: phase command ${cmd} is not in detect.names`);
    }
  }
});

test('manifest validation rejects an empty detect block', () => {
  assert.throws(() => validate({ id: 'x', name: 'X', detect: {} }, 'x.json'), /detect/);
  assert.throws(() => validate({ id: 'Bad Id', name: 'X' }, 'x.json'), /id/);
});
