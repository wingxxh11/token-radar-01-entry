// Token Radar v5 entry point: snapshot in, board + dashboard + dossier out.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const REPO_DIR = dirname(fileURLToPath(import.meta.url));
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function argValue(flag: string): string | null {
  const i = process.argv.indexOf(flag);
  if (i === -1) return null;
  const value = process.argv[i + 1];
  if (value === undefined) throw new Error(`${flag} needs a value`);
  return value;
}

function resolveInput(path: string): string {
  if (!existsSync(path)) throw new Error(`input not found: ${path}`);
  if (statSync(path).isDirectory()) return join(path, 'snapshot.json');
  return path;
}

/** Copy a tree of regular files, skipping dot-names at every level. */
function copyTree(from: string, to: string): string[] {
  const copied: string[] = [];
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const src = join(from, entry.name);
    const dst = join(to, entry.name);
    if (entry.isDirectory()) {
      copied.push(...copyTree(src, dst));
    } else if (entry.isFile()) {
      copyFileSync(src, dst);
      copied.push(entry.name);
    }
  }
  return copied;
}

function usd(v: number): string {
  return `$${Math.round(v).toLocaleString('en-US')}`;
}

function main(): void {
  const inputArg = argValue('--input') ?? '/input';
  const outputDir = argValue('--output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const snapshotPath = resolveInput(inputArg);
  const snapshot = parseSnapshot(JSON.parse(readFileSync(snapshotPath, 'utf8')));

  const { board, radar } = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) throw new Error(`board check failed: ${issue}`);

  mkdirSync(outputDir, { recursive: true });
  writeFileSync(join(outputDir, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
  writeFileSync(join(outputDir, 'data.js'), dataScript(radar));

  const dashboardFiles = copyTree(join(REPO_DIR, 'dashboard'), join(outputDir, 'dashboard'));
  if (!dashboardFiles.includes('index.html')) {
    throw new Error('dashboard must include index.html');
  }
  if (!dashboardFiles.some((f) => f.endsWith('.css'))) {
    throw new Error('dashboard must include at least one .css file');
  }
  if (!dashboardFiles.some((f) => f.endsWith('.js'))) {
    throw new Error('dashboard must include at least one .js file');
  }

  const shotFiles = copyTree(join(REPO_DIR, 'screenshots'), join(outputDir, 'screenshots'));
  if (shotFiles.length < 3 || shotFiles.length > 4) {
    throw new Error(`screenshots must number 3..4, found ${shotFiles.length}`);
  }
  for (const name of shotFiles) {
    if (!PLAIN_NAME.test(name)) throw new Error(`screenshot name is not plain: ${name}`);
  }

  const dossier = buildDossier(outputDir, {
    text_max_bytes: 65536,
    screenshots: { max: 4, max_bytes: 524288 },
    dashboard: { max_files: 400, max_bytes: 4194304 },
  });
  writeFileSync(join(outputDir, 'dossier.json'), dossier);

  const cal = radar.calibration;
  const shipped = cal.backtest[0];
  const corePositive = board.filter((row) => {
    const tiers = row.farm_totals.tiers as { expected_value_usd: number }[];
    return tiers[1].expected_value_usd > 0;
  }).length;
  const top = board[0];
  console.log(
    `Token Radar v5: ${snapshot.protocols.length} protocols, ${radar.board_size} board rows (${radar.early_size} early), ${radar.live.length} live rows shown.`,
  );
  console.log(
    `Calibration: ${cal.live_samples} live samples, exponent ${cal.size_exponent.toFixed(4)}, LOO median |log err| ${shipped.median_abs_log_error.toFixed(4)}, within-3x ${shipped.within_3x_pct}%, 80% coverage ${cal.conformal.coverage80_global_pct}%.`,
  );
  console.log(
    `Top signal: ${top.name} ${usd(top.implied_value_usd)}. Farm realism: ${corePositive} of ${radar.board_size} rows Core-positive.`,
  );
  console.log(`Wrote board.json, data.js, dashboard/, screenshots/, dossier.json to ${outputDir}.`);
}

main();
