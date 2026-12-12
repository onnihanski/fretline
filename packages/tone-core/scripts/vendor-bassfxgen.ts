// Copies the BassFXGen files that pedal tones use into vendor/bassfxgen/, UNCHANGED, keeping
// BassFXGen's own paths (its js/ files import its copy of msplus-kit by relative path, so that
// copy comes along under vendor/bassfxgen/vendor/msplus-kit/). Writes vendor/bassfxgen/SOURCE.json
// with the commit and a SHA-256 of each file; packages/tone-core/test/vendor.test.ts fails if a
// copied file is edited here. Change files in BassFXGen, then copy again.
//
// Usage: bun packages/tone-core/scripts/vendor-bassfxgen.ts <path to a BassFXGen checkout>
// The checkout should be at a merged commit of main, with no local changes in these files.
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';

const source = process.argv[2];
if (!source) {
  console.error('Usage: bun packages/tone-core/scripts/vendor-bassfxgen.ts <path to a BassFXGen checkout>');
  process.exit(1);
}
const root = join(import.meta.dir, '../../..');
const { files } = JSON.parse(readFileSync(join(import.meta.dir, 'vendor-files.json'), 'utf8')) as { files: string[] };
const git = (...args: string[]) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8' }).trim();

if (git('status', '--porcelain', '--', ...files)) {
  console.error('The BassFXGen checkout has local changes in these files: commit or stash them first.');
  process.exit(1);
}
const commit = git('rev-parse', 'HEAD');
const target = join(root, 'vendor/bassfxgen');
rmSync(target, { recursive: true, force: true });

const hashes: Record<string, string> = {};
for (const file of files) {
  const to = join(target, file);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(join(source, file), to);
  hashes[file] = createHash('sha256').update(readFileSync(to)).digest('hex');
}
const sourceJson = {
  repo: 'https://github.com/onnihanski/BassFXGen',
  commit,
  licence: 'MIT, Copyright (c) 2026 Onni Hanski (LICENSE; msplus-kit: vendor/msplus-kit/LICENSE)',
  files: hashes,
};
writeFileSync(join(target, 'SOURCE.json'), `${JSON.stringify(sourceJson, null, 2)}\n`);
console.log(`Copied ${files.length} files from BassFXGen ${commit.slice(0, 7)}.`);
