import { execSync } from 'node:child_process';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const stage = path.join(root, 'sea', 'stage');
const release = path.join(root, 'release');
const appVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version || '0.1.0';
const unlockKey = crypto.randomBytes(16).toString('hex');
const trialKey = crypto.randomBytes(16).toString('hex');

function rm(p) { fs.rmSync(p, { recursive: true, force: true }); }
function mkdir(p) { fs.mkdirSync(p, { recursive: true }); }
function copyDir(src, dst) {
  if (!fs.existsSync(src)) return;
  mkdir(dst);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

rm(stage); rm(release); mkdir(stage); mkdir(release);

console.log('Building frontend...');
execSync('npm run build', { cwd: root, stdio: 'inherit' });

console.log('Bundling server...');
await esbuild.build({
  entryPoints: [path.join(root, 'server', 'index.js')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'node26',
  outfile: path.join(stage, 'server-bundle.cjs'),
  external: ['better-sqlite3', 'tesseract.js', 'tesseract.js-core', 'pdf-parse'],
  logLevel: 'info',
});

console.log('Staging assets...');
copyDir(path.join(root, 'dist'), path.join(stage, 'dist'));
copyDir(path.join(root, 'server', 'migrations'), path.join(stage, 'migrations'));
// Per-release metadata
fs.writeFileSync(path.join(stage, 'VERSION'), appVersion);
fs.writeFileSync(path.join(stage, 'unlock-key.txt'), unlockKey);
fs.writeFileSync(path.join(stage, 'trial-key.txt'), trialKey);
// Save the key for the owner alongside the exe
fs.writeFileSync(path.join(release, 'activation-code.txt'), unlockKey);
fs.writeFileSync(path.join(release, 'free-trial-code.txt'), trialKey);
console.log('Activation code for this release:', unlockKey);
console.log('Free trial code for this release:', trialKey);

// copy external packages with dependency closure
const visited = new Set();
function copyPkg(name) {
  if (visited.has(name)) return;
  visited.add(name);
  const src = path.join(root, 'node_modules', name);
  if (!fs.existsSync(src)) return;
  copyDir(src, path.join(stage, 'node_modules', name));
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf8')); } catch {}
  const deps = { ...(meta.dependencies || {}), ...(meta.optionalDependencies || {}) };
  for (const dep of Object.keys(deps)) copyPkg(dep);
}
for (const p of ['better-sqlite3', 'tesseract.js', 'tesseract.js-core', 'pdf-parse']) copyPkg(p);

// build asset map
const assets = {};
function walk(dir, base) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(base, full).replace(/\\/g, '/');
    if (entry.isDirectory()) walk(full, base);
    else assets[rel] = full;
  }
}
walk(stage, stage);

const config = {
  main: path.join(root, 'sea', 'sea-bootstrap.mjs'),
  mainFormat: 'module',
  output: path.join(release, 'LexStudious.exe'),
  disableExperimentalSEAWarning: true,
  useCodeCache: true,
  assets,
};
const configPath = path.join(root, 'sea-config.json');
fs.writeFileSync(configPath, JSON.stringify(config, null, 2));

console.log('Building SEA executable...');
execSync(`node --build-sea "${configPath}"`, { cwd: root, stdio: 'inherit' });

console.log('Done. Output:', path.join(release, 'LexStudious.exe'));
