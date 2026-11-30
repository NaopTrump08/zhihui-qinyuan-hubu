import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const harmonyRawWwwDir = path.join(
  rootDir,
  'harmonyos',
  'entry',
  'src',
  'main',
  'resources',
  'rawfile',
  'www',
);

if (!fs.existsSync(distDir)) {
  console.error('[sync:harmony] dist/ directory missing. Run `npm run build` first.');
  process.exit(1);
}

fs.rmSync(harmonyRawWwwDir, { recursive: true, force: true });
fs.mkdirSync(harmonyRawWwwDir, { recursive: true });
fs.cpSync(distDir, harmonyRawWwwDir, { recursive: true });

console.log(`[sync:harmony] Synced dist/ -> ${path.relative(rootDir, harmonyRawWwwDir)}`);
