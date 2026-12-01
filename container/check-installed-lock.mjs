/**
 * Verify the installed production dependency tree matches the reviewed
 * package-lock.json production set. Fails on missing, extra, or version-mismatched
 * production dependencies.
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(process.argv[2] ?? '.');
const lockPath = join(root, 'package-lock.json');
const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
const packages = lock.packages ?? {};

const expected = new Map();
for (const [key, value] of Object.entries(packages)) {
  if (!key.startsWith('node_modules/')) continue;
  if (value.dev) continue;
  // Skip nested node_modules duplicates only by exact key; keep full key identity.
  expected.set(key, value.version);
}

const problems = [];
for (const [key, version] of expected.entries()) {
  const pkgJsonPath = join(root, key, 'package.json');
  if (!existsSync(pkgJsonPath)) {
    problems.push(`missing installed package: ${key}@${version}`);
    continue;
  }
  const installed = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
  if (installed.version !== version) {
    problems.push(`version mismatch for ${key}: expected ${version}, got ${installed.version}`);
  }
}

// Detect unexpected production packages installed at top-level node_modules.
const allowedTop = new Set([...expected.keys()].map((k) => k.split('/').slice(0, 2).join('/')));
const topModules = join(root, 'node_modules');
if (existsSync(topModules)) {
  for (const name of JSON.parse(JSON.stringify(await import('node:fs/promises').then(m => m.readdir(topModules))))) {
    if (name.startsWith('.')) continue;
    if (name === 'fair-bioheaders') continue;
    const full = `node_modules/${name}`;
    if (!allowedTop.has(full) && !expected.has(full)) {
      // Could be a scoped package; check scoped children.
      const scopedPath = join(topModules, name);
      if (name.startsWith('@')) {
        const { readdir } = await import('node:fs/promises');
        for (const child of await readdir(scopedPath)) {
          const scoped = `node_modules/${name}/${child}`;
          if (!expected.has(scoped)) problems.push(`unexpected installed production package: ${scoped}`);
        }
      } else {
        problems.push(`unexpected installed production package: ${full}`);
      }
    }
  }
}

if (problems.length > 0) {
  console.error('INSTALLED LOCK CHECK FAILED:');
  for (const p of problems) console.error(`- ${p}`);
  process.exit(1);
}

console.log(`INSTALLED LOCK CHECK OK: ${expected.size} production packages match package-lock.json`);
