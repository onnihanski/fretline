// vendor/bassfxgen/ holds files copied unchanged from BassFXGen. An edit here would split the two
// apps quietly (the same seed would stop giving the same tone), so the copies must match
// SOURCE.json, and every file they import must be copied too.
import { expect, test } from 'bun:test';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, normalize } from 'node:path';

const vendor = join(import.meta.dir, '../../../vendor/bassfxgen');
const source = JSON.parse(readFileSync(join(vendor, 'SOURCE.json'), 'utf8')) as { commit: string; files: Record<string, string> };
const { files } = JSON.parse(readFileSync(join(import.meta.dir, '../scripts/vendor-files.json'), 'utf8')) as { files: string[] };

function walk(dir: string): string[] {
  return readdirSync(join(vendor, dir)).flatMap((name) => {
    const path = dir ? `${dir}/${name}` : name;
    return statSync(join(vendor, path)).isDirectory() ? walk(path) : [path];
  });
}

test('the copied files are exactly the listed ones', () => {
  const present = walk('')
    .filter((f) => f !== 'SOURCE.json')
    .sort();
  expect(present).toEqual([...files].sort());
  expect(Object.keys(source.files).sort()).toEqual([...files].sort());
});

test('no copied file was edited here (change it in BassFXGen and copy again)', () => {
  for (const file of files) {
    const hash = createHash('sha256')
      .update(readFileSync(join(vendor, file)))
      .digest('hex');
    if (hash !== source.files[file]) throw new Error(`${file} differs from BassFXGen ${source.commit.slice(0, 7)}`);
  }
});

test('every import of a copied file is copied too', () => {
  for (const file of files.filter((f) => f.endsWith('.js'))) {
    const text = readFileSync(join(vendor, file), 'utf8');
    for (const [, spec] of text.matchAll(/from '(\.[^']+)'/g)) {
      const target = normalize(join(dirname(file), spec!));
      if (!files.includes(target)) throw new Error(`${file} imports ${spec}, which is not in scripts/vendor-files.json`);
    }
  }
});
