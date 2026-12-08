// Token Radar v5 entrypoint (Node 22, standard library only).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), prices every rankable
// pre-token protocol with the calibrated estimator in lib/model.ts, and writes the four hand-ins:
// the ranked board at /output/board.json, the dashboard dataset at /output/data.js, this repo's
// dashboard/ and screenshots/ copied into /output, and /output/dossier.json last, built with the
// vendored make.fun library exactly as the scorer rebuilds it.
//
// v5 keeps the v3/v4 estimator bit-for-bit and changes only the farm economics: tier expected
// values now carry a stated community-allocation share, a launch scenario weight and a farmed-
// capital denominator, and each tier states the allocation it needs to break even.
//
// Locally: mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function fail(message: string): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(1);
}

function arg(name: string, fallback: string): string {
  const args = process.argv.slice(2);
  const at = args.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < args.length) return args[at + 1]!;
  const joined = args.find((a) => a.startsWith(`--${name}=`));
  return joined === undefined ? fallback : joined.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input`);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyTree(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const path = join(from, entry.name);
    if (entry.isDirectory()) {
      copied.push(...copyTree(path, join(to, entry.name)).map((n) => `${entry.name}/${n}`));
    } else if (entry.isFile() && statSync(path).isFile()) {
      copyFileSync(path, join(to, entry.name));
      copied.push(entry.name);
    }
  }
  return copied;
}

const pageFiles = copyTree(join(repoRoot, 'dashboard'), join(out, 'dashboard'));
if (!pageFiles.includes('index.html')) fail('dashboard/ holds no index.html');
if (!pageFiles.some((n) => n.endsWith('.css'))) fail('dashboard/ holds no .css file');
if (!pageFiles.some((n) => n.endsWith('.js'))) fail('dashboard/ holds no .js file');

const shots = copyTree(join(repoRoot, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3 || shots.length > 4) fail(`screenshots/ holds ${shots.length} images: hand in 3 or 4, the board, a detail view and a filtered view`);
for (const name of shots) {
  const base = name.slice(name.lastIndexOf('/') + 1);
  if (!PLAIN_NAME.test(base)) fail(`screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters`);
}

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: { max: 4, max_bytes: 524_288 },
    dashboard: { max_files: 400, max_bytes: 4_194_304 },
  }),
);

const flatRow = radar.calibration.backtest.find((b) => b.method.startsWith('Flat'))!;
const corePositive = board.filter((r) => r.farm_totals.tiers.find((t) => t.name === 'Core')!.expected_value_usd > 0).length;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows ranked (${radar.early_size} early, ${radar.live_size} live shown at market value)\n` +
    `token radar: interquartile-mean calibration on ${radar.calibration.live_samples} live protocols (size exponent ${radar.calibration.size_exponent.toFixed(4)}, leave-one-out median log error ${radar.calibration.backtest[0]!.median_abs_log_error} vs ${flatRow.median_abs_log_error} flat; conformal q50 ${radar.calibration.conformal.q50}, q80 ${radar.calibration.conformal.q80})\n` +
    `token radar: farm realism at a stated 10% allocation: ${corePositive} of ${board.length} rows pay at the Core tier; top signals: ${board.slice(0, 3).map((r) => `#${r.rank} ${r.name} $${r.implied_value_usd.toLocaleString('en-US')} (80% band $${r.implied_low_usd.toLocaleString('en-US')}-$${r.implied_high_usd.toLocaleString('en-US')})`).join('; ')}\n` +
    `token radar: wrote board.json, data.js, dashboard (${pageFiles.length} files), screenshots (${shots.length} images) and dossier.json under ${out}\n`,
);
