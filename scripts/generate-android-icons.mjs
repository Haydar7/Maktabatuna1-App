#!/usr/bin/env node
/**
 * Generates crisp legacy & adaptive raster launcher icons across all Android DPI
 * buckets directly via ImageMagick drawing primitives (no rsvg delegate needed).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RES = path.join(ROOT, 'android/app/src/main/res');

const LEGACY_SIZES = {
  'mipmap-mdpi': 48,
  'mipmap-hdpi': 72,
  'mipmap-xhdpi': 96,
  'mipmap-xxhdpi': 144,
  'mipmap-xxxhdpi': 192,
};

const BG = '#f3f0e7';
const PRIMARY = '#1f6b5c';
const PRIMARY_SOFT = 'rgba(31,107,92,0.34)';
const ACCENT = '#8f6a2e';

function drawEmblemArgs(size, transparentBg) {
  const s = size / 108;
  const cx = (x) => ((x * 1.3333 + 22) * s).toFixed(2);
  const cy = (y) => ((y * 1.3333 + 22) * s).toFixed(2);
  const sw = Math.max(1.2, 2.1 * s).toFixed(2);
  const r = (size * 0.22).toFixed(1);

  const args = ['-size', `${size}x${size}`, `xc:${transparentBg ? 'none' : BG}`];
  if (!transparentBg) {
    args.push(
      '-fill', BG,
      '-draw', `roundrectangle 0,0 ${size - 1},${size - 1} ${r},${r}`
    );
  }
  // Rotated diamond frame
  args.push(
    '-fill', 'none',
    '-stroke', PRIMARY_SOFT,
    '-strokewidth', sw,
    '-draw', `polygon ${cx(24)},${cy(6)} ${cx(42)},${cy(24)} ${cx(24)},${cy(42)} ${cx(6)},${cy(24)}`
  );
  // Open book silhouette
  args.push(
    '-stroke', 'none',
    '-fill', PRIMARY,
    '-draw',
    `path 'M ${cx(13)},${cy(18.5)} C ${cx(17.2)},${cy(16.6)} ${cx(21)},${cy(17.8)} ${cx(24)},${cy(20.6)} C ${cx(27)},${cy(17.8)} ${cx(30.8)},${cy(16.6)} ${cx(35)},${cy(18.5)} L ${cx(35)},${cy(32.5)} C ${cx(30.8)},${cy(30.8)} ${cx(27)},${cy(32)} ${cx(24)},${cy(34.4)} C ${cx(21)},${cy(32)} ${cx(17.2)},${cy(30.8)} ${cx(13)},${cy(32.5)} Z'`
  );
  // Spine divider line
  args.push(
    '-fill', 'none',
    '-stroke', BG,
    '-strokewidth', Math.max(1.2, 2.3 * s).toFixed(2),
    '-draw', `line ${cx(24)},${cy(20.6)} ${cx(24)},${cy(34.4)}`
  );
  // Top gold accent dot
  args.push(
    '-stroke', 'none',
    '-fill', ACCENT,
    '-draw', `circle ${cx(24)},${cy(12.1)} ${cx(24)},${cy(14.0)}`
  );
  return args;
}

if (!fs.existsSync(RES)) {
  throw new Error(`Android res directory not found: ${RES}`);
}

for (const [folder, size] of Object.entries(LEGACY_SIZES)) {
  const dir = path.join(RES, folder);
  fs.mkdirSync(dir, { recursive: true });
  const outSquare = path.join(dir, 'ic_launcher.png');
  const outRound = path.join(dir, 'ic_launcher_round.png');
  const outFg = path.join(dir, 'ic_launcher_foreground.png');

  execFileSync('convert', [...drawEmblemArgs(size, false), outSquare]);
  execFileSync('convert', [
    outSquare,
    '(', '+clone', '-alpha', 'transparent', '-fill', 'white',
    '-draw', `circle ${size / 2},${size / 2} ${size / 2},0`, ')',
    '-compose', 'CopyOpacity', '-composite', outRound,
  ]);
  const fgSize = Math.round(size * 2.25);
  execFileSync('convert', [...drawEmblemArgs(fgSize, true), outFg]);
  console.log(`[icons] ${folder}: ${size}px square/round + ${fgSize}px foreground`);
}
