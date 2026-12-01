/** Verify every installed production package path against the reviewed lock. */
import { readFileSync, existsSync, readdirSync, lstatSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(process.argv[2] ?? '.');
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
if (!lock.packages || typeof lock.packages !== 'object') {
  throw new Error('package-lock.json must contain its complete packages path map');
}
const expected = new Map(Object.entries(lock.packages)
  .filter(([key, value]) => key.startsWith('node_modules/') && !value.dev)
  .map(([key, value]) => [key, value.version]));
const installed = new Map();
const problems = [];

function visitPackage(key, entry) {
  // npm ci installs real directories. Refuse links rather than following a
  // different tree, escaping the installation root, or encountering cycles.
  if (!entry.isDirectory()) {
    problems.push(`not an installed package directory: ${key}`);
    return;
  }
  const manifest = join(root, key, 'package.json');
  if (!existsSync(manifest)) {
    problems.push(`missing installed package manifest: ${key}`);
  } else {
    installed.set(key, JSON.parse(readFileSync(manifest, 'utf8')).version);
  }
  visitModules(`${key}/node_modules`);
}

function visitModules(key) {
  const dir = join(root, key);
  let status;
  try {
    status = lstatSync(dir);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  // Check the modules directory itself, not just its package entries. lstat
  // also exposes dangling links and cycles without following them.
  if (!status.isDirectory()) {
    problems.push(`not an installed modules directory: ${key}`);
    return;
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.bin' || entry.name === '.package-lock.json') continue;
    const child = `${key}/${entry.name}`;
    if (entry.name.startsWith('@') && entry.isDirectory()) {
      for (const scoped of readdirSync(join(root, child), { withFileTypes: true })) {
        visitPackage(`${child}/${scoped.name}`, scoped);
      }
    } else {
      visitPackage(child, entry);
    }
  }
}
visitModules('node_modules');

for (const [key, version] of expected) {
  if (!installed.has(key)) problems.push(`missing installed package: ${key}@${version}`);
  else if (installed.get(key) !== version) {
    problems.push(`version mismatch for ${key}: expected ${version}, got ${installed.get(key)}`);
  }
}
for (const key of installed.keys()) {
  // The application tarball is extracted separately, not resolved as a lock
  // dependency. Only this exact root path is exempt; still scan beneath it.
  if (key !== 'node_modules/fair-bioheaders' && !expected.has(key)) {
    problems.push(`unexpected installed production package: ${key}`);
  }
}
if (problems.length) {
  console.error('INSTALLED LOCK CHECK FAILED:');
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}
console.log(`INSTALLED LOCK CHECK OK: ${expected.size} production packages match package-lock.json`);
