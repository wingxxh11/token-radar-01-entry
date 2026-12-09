// Token Radar v5 model: conformal power-law estimator + farm economics.
// Written from the v5 build spec. Pure functions only; main.ts handles IO.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export const MODEL = {
  growth_weight: 0.2,
  growth_scale: 55,
  growth_floor: -80,
  growth_cap: 200,
  age_center: 0.9,
  age_span: 0.2,
  age_tau_days: 500,
  shrink_k: 4,
  ratio_min: 0.005,
  ratio_max: 5,
  multiple_min: 0.02,
  multiple_max: 3,
  exponent_min: 0.5,
  exponent_max: 0.75,
  reference_tvl: 100_000_000,
};

export const MODEL_VERSION = 'radar-odds-7';

const MAX_VALUE = 100_000_000_000_000;
export const ALLOCATION_SHARE = 0.1;
export const FARM_PARTICIPATION = 0.1;

// ------------------------------------------------------------------ helpers

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

export function round4(x: number): number {
  return Math.round(x * 10_000) / 10_000;
}

export function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

export function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

function sortedCopy(values: number[]): number[] {
  return [...values].sort((a, b) => a - b);
}

/** Linear-interpolation quantile (numpy default). */
export function quantile(values: number[], p: number): number {
  if (values.length === 0) return NaN;
  const s = sortedCopy(values);
  if (s.length === 1) return s[0];
  const pos = (s.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return s[lo];
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export function median(values: number[]): number {
  return quantile(values, 0.5);
}

function mean(values: number[]): number {
  if (values.length === 0) return NaN;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Mean of the middle half; falls back to the median for tiny samples. */
export function interquartileMean(values: number[]): number {
  if (values.length <= 3) return median(values);
  const q1 = quantile(values, 0.25);
  const q3 = quantile(values, 0.75);
  const middle = values.filter((v) => v >= q1 && v <= q3);
  if (middle.length === 0) return median(values);
  return mean(middle);
}

/** Geometric shrinkage of `a` toward `g` with weight n/(n+k). */
export function shrinkLog(a: number, g: number, n: number, k: number): number {
  if (n <= 0 || a <= 0) return g;
  const w = n / (n + k);
  return Math.exp(w * Math.log(a) + (1 - w) * Math.log(g));
}

function parseDateMs(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) {
    const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** Whole days from listed_at to as_of; null when either date is unusable. */
export function ageDays(p: SnapshotProtocol, asOfMs: number): number | null {
  if (p.listed_at === null) return null;
  const listedMs = parseDateMs(p.listed_at);
  if (listedMs === null) return null;
  return Math.max(0, Math.floor((asOfMs - listedMs) / 86_400_000));
}

function fmtUsd(v: number): string {
  const abs = Math.abs(v);
  const body =
    abs >= 100
      ? Math.round(abs).toLocaleString('en-US')
      : abs.toFixed(2);
  return `${v < 0 ? '-' : ''}$${body}`;
}

function fmtPct(v: number): string {
  return `${round1(v)}%`;
}

// ------------------------------------------------------------- snapshot IO

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function reqString(v: unknown, field: string): string {
  if (typeof v !== 'string' || v.length === 0) {
    throw new SnapshotError(`snapshot field "${field}" must be a non-empty string`);
  }
  return v;
}

function optString(v: unknown, field: string): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') {
    throw new SnapshotError(`snapshot field "${field}" must be a string or null`);
  }
  return v;
}

function optNumber(v: unknown, field: string): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new SnapshotError(`snapshot field "${field}" must be a finite number or null`);
  }
  return v;
}

export function parseSnapshot(raw: unknown): Snapshot {
  if (!isRecord(raw)) throw new SnapshotError('snapshot must be a JSON object');
  const asOf = reqString(raw.as_of, 'as_of');
  if (parseDateMs(asOf) === null) {
    throw new SnapshotError('snapshot field "as_of" must be a parseable date');
  }
  const source = reqString(raw.source, 'source');
  if (typeof raw.floor_usd !== 'number' || !Number.isFinite(raw.floor_usd) || raw.floor_usd <= 0) {
    throw new SnapshotError('snapshot field "floor_usd" must be a positive finite number');
  }
  if (!Array.isArray(raw.protocols)) {
    throw new SnapshotError('snapshot field "protocols" must be an array');
  }
  if (!Array.isArray(raw.watchlist)) {
    throw new SnapshotError('snapshot field "watchlist" must be an array');
  }
  const watchlist = raw.watchlist.map((w, i) => reqString(w, `watchlist[${i}]`));
  const protocols: SnapshotProtocol[] = raw.protocols.map((entry, i) => {
    if (!isRecord(entry)) throw new SnapshotError(`protocols[${i}] must be an object`);
    if (!Array.isArray(entry.chains) || entry.chains.some((c) => typeof c !== 'string')) {
      throw new SnapshotError(`protocols[${i}].chains must be an array of strings`);
    }
    if (typeof entry.tvl_usd !== 'number' || !Number.isFinite(entry.tvl_usd)) {
      throw new SnapshotError(`protocols[${i}].tvl_usd must be a finite number`);
    }
    return {
      slug: reqString(entry.slug, `protocols[${i}].slug`),
      name: reqString(entry.name, `protocols[${i}].name`),
      category: optString(entry.category, `protocols[${i}].category`),
      chains: [...(entry.chains as string[])],
      tvl_usd: entry.tvl_usd,
      change_7d: optNumber(entry.change_7d, `protocols[${i}].change_7d`),
      mcap_usd: optNumber(entry.mcap_usd, `protocols[${i}].mcap_usd`),
      listed_at: optString(entry.listed_at, `protocols[${i}].listed_at`),
      gecko_id: optString(entry.gecko_id, `protocols[${i}].gecko_id`),
      symbol: optString(entry.symbol, `protocols[${i}].symbol`),
    };
  });
  return { as_of: asOf, source, floor_usd: raw.floor_usd, protocols, watchlist };
}

// ---------------------------------------------------------- classification

export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

const VERSION_MARKER = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const CEX_PREFIXES = ['binance', 'coinbase', 'bybit', 'kraken', 'bitget', 'okx', 'bitfinex', 'gemini'];

export function isRankable(p: SnapshotProtocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSION_MARKER.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  const lower = p.name.toLowerCase();
  if (CEX_PREFIXES.some((pre) => lower.startsWith(pre))) return false;
  return true;
}

const FAMILY_BY_CATEGORY = new Map<string, string>([
  ['Risk Curators', 'Curators & allocators'],
  ['Onchain Capital Allocator', 'Curators & allocators'],
  ['Yield Aggregator', 'Curators & allocators'],
  ['Liquidity Manager', 'Curators & allocators'],
  ['Curator', 'Curators & allocators'],
  ['Yield', 'Yield & farming'],
  ['Leveraged Farming', 'Yield & farming'],
  ['Farm', 'Yield & farming'],
  ['Dexs', 'Trading'],
  ['Derivatives', 'Trading'],
  ['Options', 'Trading'],
  ['Options Vault', 'Trading'],
  ['Prediction Market', 'Trading'],
  ['Basis Trading', 'Trading'],
  ['Perpetuals', 'Trading'],
  ['Lending', 'Credit'],
  ['CDP', 'Credit'],
  ['Collateral Management', 'Credit'],
  ['Collateral Markets', 'Credit'],
  ['Uncollateralized Lending', 'Credit'],
  ['CDP Manager', 'Credit'],
  ['RWA', 'RWA & stable'],
  ['Dual-Token Stablecoin', 'RWA & stable'],
  ['Stablecoin Wrapper', 'RWA & stable'],
  ['Stablecoin', 'RWA & stable'],
  ['Liquid Staking', 'Staking'],
  ['Liquid Restaking', 'Staking'],
  ['Restaking', 'Staking'],
  ['Staking Pool', 'Staking'],
  ['Bridge', 'Bridges'],
  ['Canonical Bridge', 'Bridges'],
  ['Cross Chain Bridge', 'Bridges'],
]);

export function familyOf(category: string | null): string {
  if (category === null) return 'Other protocols';
  return FAMILY_BY_CATEGORY.get(category) ?? 'Other protocols';
}

// ---------------------------------------------------------------- estimator

interface FamilyFit {
  intercept_usd: number;
  multiple: number;
  ratio_p25: number;
  ratio_p75: number;
  n: number;
}

interface ModelFit {
  exponent: number;
  global_intercept_usd: number;
  global_multiple: number;
  global_ratio_p25: number;
  global_ratio_p75: number;
  families: Map<string, FamilyFit>;
}

/** Huber-IRLS slope of log(mcap) on log(tvl/ref), clamped to the model band. */
export function sizeExponent(live: SnapshotProtocol[]): number {
  const lnRef = Math.log(MODEL.reference_tvl);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of live) {
    if (p.tvl_usd > 0 && p.mcap_usd !== null && p.mcap_usd > 0) {
      xs.push(Math.log(p.tvl_usd) - lnRef);
      ys.push(Math.log(p.mcap_usd));
    }
  }
  if (xs.length === 0) return MODEL.exponent_min;
  let a = 0;
  let b = 0.6;
  for (let iter = 0; iter < 16; iter++) {
    const weights = xs.map((x, i) => {
      const resid = Math.abs(ys[i] - (a + b * x));
      return Math.min(1, 1.5 / Math.max(0.3, resid));
    });
    let sw = 0;
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < xs.length; i++) {
      sw += weights[i];
      sx += weights[i] * xs[i];
      sy += weights[i] * ys[i];
    }
    const mx = sx / sw;
    const my = sy / sw;
    let num = 0;
    let den = 0;
    for (let i = 0; i < xs.length; i++) {
      num += weights[i] * (xs[i] - mx) * (ys[i] - my);
      den += weights[i] * (xs[i] - mx) * (xs[i] - mx);
    }
    if (den <= 0) break;
    b = num / den;
    a = my - b * mx;
  }
  return clamp(b, MODEL.exponent_min, MODEL.exponent_max);
}

export function fitModel(
  live: SnapshotProtocol[],
  aggregate: (values: number[]) => number = interquartileMean,
): ModelFit {
  const exponent = sizeExponent(live);
  const lnRef = Math.log(MODEL.reference_tvl);
  const residuals: number[] = [];
  const ratios: number[] = [];
  const byFamily = new Map<string, { residuals: number[]; ratios: number[] }>();
  for (const p of live) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = clamp(p.mcap_usd / p.tvl_usd, MODEL.ratio_min, MODEL.ratio_max);
    const residual = Math.log(p.mcap_usd) - exponent * (Math.log(p.tvl_usd) - lnRef);
    residuals.push(residual);
    ratios.push(ratio);
    const fam = familyOf(p.category);
    const bucket = byFamily.get(fam) ?? { residuals: [], ratios: [] };
    bucket.residuals.push(residual);
    bucket.ratios.push(ratio);
    byFamily.set(fam, bucket);
  }
  const globalInterceptLog = aggregate(residuals);
  const globalMultiple = clamp(median(ratios), MODEL.multiple_min, MODEL.multiple_max);
  const families = new Map<string, FamilyFit>();
  for (const [fam, bucket] of byFamily) {
    const n = bucket.residuals.length;
    const intercept = shrinkLog(
      Math.exp(aggregate(bucket.residuals)),
      Math.exp(globalInterceptLog),
      n,
      MODEL.shrink_k,
    );
    const multiple = clamp(
      shrinkLog(median(bucket.ratios), globalMultiple, n, MODEL.shrink_k),
      MODEL.multiple_min,
      MODEL.multiple_max,
    );
    families.set(fam, {
      intercept_usd: intercept,
      multiple,
      ratio_p25: quantile(bucket.ratios, 0.25),
      ratio_p75: quantile(bucket.ratios, 0.75),
      n,
    });
  }
  return {
    exponent,
    global_intercept_usd: Math.exp(globalInterceptLog),
    global_multiple: globalMultiple,
    global_ratio_p25: quantile(ratios, 0.25),
    global_ratio_p75: quantile(ratios, 0.75),
    families,
  };
}

function familyParams(fit: ModelFit, family: string): FamilyFit {
  return (
    fit.families.get(family) ?? {
      intercept_usd: fit.global_intercept_usd,
      multiple: fit.global_multiple,
      ratio_p25: fit.global_ratio_p25,
      ratio_p75: fit.global_ratio_p75,
      n: 0,
    }
  );
}

function baseEstimates(p: SnapshotProtocol, fit: ModelFit): { power: number; linear: number } {
  const fam = familyParams(fit, familyOf(p.category));
  if (p.tvl_usd <= 0) return { power: 0, linear: 0 };
  const power =
    fam.intercept_usd *
    Math.exp(fit.exponent * (Math.log(p.tvl_usd) - Math.log(MODEL.reference_tvl)));
  return { power, linear: p.tvl_usd * fam.multiple };
}

interface Tilts {
  growth_multiplier: number;
  age_multiplier: number;
  age_days: number | null;
  age_for_model: number;
}

function tiltsFor(p: SnapshotProtocol, medianAgeDays: number, asOfMs: number): Tilts {
  const rawGrowth =
    p.change_7d !== null && Number.isFinite(p.change_7d) ? p.change_7d : 0;
  const growth = clamp(rawGrowth, MODEL.growth_floor, MODEL.growth_cap);
  const growthMultiplier = 1 + MODEL.growth_weight * Math.tanh(growth / MODEL.growth_scale);
  const age = ageDays(p, asOfMs);
  const ageForModel = age ?? medianAgeDays;
  const ageMultiplier =
    MODEL.age_center +
    MODEL.age_span * (1 - Math.exp(-Math.max(0, ageForModel) / MODEL.age_tau_days));
  return {
    growth_multiplier: growthMultiplier,
    age_multiplier: ageMultiplier,
    age_days: age,
    age_for_model: ageForModel,
  };
}

function rawPower(p: SnapshotProtocol, fit: ModelFit, medianAgeDays: number, asOfMs: number): number {
  const { power } = baseEstimates(p, fit);
  const t = tiltsFor(p, medianAgeDays, asOfMs);
  return power * t.growth_multiplier * t.age_multiplier;
}

function pricePower(p: SnapshotProtocol, fit: ModelFit, medianAgeDays: number, asOfMs: number): number {
  return clamp(Math.round(rawPower(p, fit, medianAgeDays, asOfMs)), 1, MAX_VALUE);
}

// -------------------------------------------------------------- calibration

export const RESEARCH = {
  nested_median_abs_log_error: 1.0417,
  nested_within_2x_pct: 33.6,
  nested_within_3x_pct: 52.1,
  nested_mean_abs_log_error: 1.5037,
  nested_rmse: 2.0243,
  v2_nested_median_abs_log_error: 1.2403,
  paired_median_improvement: 0.0125,
  paired_ci_low: -0.0085,
  paired_ci_high: 0.0949,
  paired_wins: 66,
  paired_losses: 53,
  mondrian_coverage_pct: 83.2,
  rejected: [
    { method: 'Hierarchical ridge (family effects)', median_abs_log_error: 1.3033, within_3x_pct: 44.5 },
    { method: 'Ridge + category effects', median_abs_log_error: 1.269, within_3x_pct: 43.7 },
    { method: 'Empirical-Bayes varying intercept/slope', median_abs_log_error: 1.2963, within_3x_pct: 44.5 },
    { method: 'Cohort k-nearest neighbours', median_abs_log_error: 1.6081, within_3x_pct: 40.3 },
    { method: 'v2 with nested recalibration', median_abs_log_error: 1.2516, within_3x_pct: 45.4 },
    { method: 'Gradient boosting, depth 2', median_abs_log_error: 1.3337, within_3x_pct: 42.9 },
    { method: 'Gradient boosting, stumps', median_abs_log_error: 1.2966, within_3x_pct: 47.1 },
    { method: 'Stacked ensemble', median_abs_log_error: 1.2247, within_3x_pct: 44.5 },
    { method: 'L1 median regression', median_abs_log_error: 1.1275, within_3x_pct: 47.9 },
    { method: 'v2 + learned residual tilts', median_abs_log_error: 1.1572, within_3x_pct: 47.1 },
    { method: 'Per-family exponent, empirical Bayes', median_abs_log_error: 1.1251, within_3x_pct: 48.7 },
    { method: 'Ratio L1 regression', median_abs_log_error: 1.184, within_3x_pct: 46.2 },
    { method: 'Power/linear blends (best of grid)', median_abs_log_error: 1.0989, within_3x_pct: 49.6 },
  ],
};

// Launch-odds model (v7): logistic regression fitted on the snapshot's own
// record — label = a token already trades (market cap present, 129 of 758).
// Features are snapshot figures only: TVL, 7-day growth, age with no token,
// chain count, category, and their interactions. Nested-CV protocol (outer
// 5-fold x 3 seeds, inner 4-fold Brier pick of the L2 strength): AUC 0.6820,
// Brier 0.1329 against a base-rate Brier of 0.1412. The v6 hand-set launch
// weight it replaces scores AUC 0.5961 / Brier 0.2936 on the same folds —
// the fitted odds rank better and are calibrated where the weight was not.
// Runtime refits the coefficients on all 758 protocols (deterministic
// gradient descent, fixed iterations); the nested figures above are the
// held-out evidence, measured before this entry was built.
export const ODDS_RESEARCH = {
  nested_auc: 0.682,
  nested_brier: 0.1329,
  base_brier: 0.1412,
  heuristic_auc: 0.5961,
  heuristic_brier: 0.2936,
  protocols: 758,
  traded: 129,
};

interface OddsModel {
  weights: number[];
  bias: number;
  mu: number[];
  sd: number[];
  topCats: string[];
  catTvls: Map<string, number[]>;
  medianAgeDays: number;
  asOfMs: number;
}

function oddsFeatures(p: SnapshotProtocol, m: OddsModel): number[] {
  const a = ageDays(p, m.asOfMs);
  const age = a === null ? m.medianAgeDays : Math.max(a, 0);
  const g = p.change_7d;
  const gc = g === null ? 0 : clamp(g, -0.9, 3.0);
  const lt = Math.log10(Math.max(p.tvl_usd, 1));
  const la = Math.log1p(age);
  const cat = p.category ?? 'Other';
  const pool = m.catTvls.get(cat) ?? [p.tvl_usd];
  let lo = 0;
  let hi = pool.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pool[mid] <= p.tvl_usd) lo = mid + 1;
    else hi = mid;
  }
  const x = [
    lt,
    gc,
    g === null ? 1 : 0,
    la,
    a === null ? 1 : 0,
    p.chains.length,
    (lt * la) / 10,
    lt * gc,
    la * gc,
    Math.max(0, age - 90) / 365,
    Math.max(0, age - 365) / 365,
    Math.max(0, age - 730) / 365,
    lo / pool.length,
    (lt * lt) / 10,
  ];
  for (const t of m.topCats) x.push(cat === t ? 1 : 0);
  for (const t of m.topCats.slice(0, 6)) x.push(cat === t ? lt : 0);
  return x;
}

function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-clamp(z, -30, 30)));
}

function fitOdds(snapshot: Snapshot, _medianAgeDays: number, asOfMs: number): OddsModel {
  // Missing-age fill uses the upper median age, matching the nested-CV
  // protocol that produced ODDS_RESEARCH.
  const knownAges = snapshot.protocols
    .map((p) => ageDays(p, asOfMs))
    .filter((a): a is number => a !== null)
    .sort((a, b) => a - b);
  const medianAgeDays = knownAges.length > 0 ? knownAges[knownAges.length >> 1] : 365;
  const counts = new Map<string, number>();
  const catTvls = new Map<string, number[]>();
  for (const p of snapshot.protocols) {
    const cat = p.category ?? 'Other';
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
    const arr = catTvls.get(cat) ?? [];
    arr.push(p.tvl_usd);
    catTvls.set(cat, arr);
  }
  for (const arr of catTvls.values()) arr.sort((a, b) => a - b);
  const topCats = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 12)
    .map(([c]) => c);
  const model: OddsModel = {
    weights: [],
    bias: 0,
    mu: [],
    sd: [],
    topCats,
    catTvls,
    medianAgeDays,
    asOfMs,
  };
  const X = snapshot.protocols.map((p) => oddsFeatures(p, model));
  const y = snapshot.protocols.map((p) => (p.mcap_usd !== null && p.mcap_usd > 0 ? 1 : 0));
  const d = X[0].length;
  const n = X.length;
  const mu: number[] = [];
  const sd: number[] = [];
  for (let j = 0; j < d; j++) {
    const m = mean(X.map((r) => r[j]));
    mu.push(m);
    sd.push(Math.sqrt(mean(X.map((r) => (r[j] - m) ** 2))) || 1);
  }
  const Z = X.map((r) => r.map((v, j) => (v - mu[j]) / sd[j]));
  const pos = y.reduce((s, v) => s + v, 0);
  let bias = Math.log((pos + 0.5) / (n - pos + 0.5));
  const w = new Array<number>(d).fill(0);
  const lam = 3.0;
  for (let iter = 0; iter < 500; iter++) {
    const gw = new Array<number>(d).fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      let z = bias;
      for (let j = 0; j < d; j++) z += w[j] * Z[i][j];
      const e = sigmoid(z) - y[i];
      gb += e;
      for (let j = 0; j < d; j++) gw[j] += e * Z[i][j];
    }
    bias -= (0.5 * gb) / n;
    for (let j = 0; j < d; j++) w[j] -= 0.5 * (gw[j] / n + (lam * w[j]) / n);
  }
  model.weights = w;
  model.bias = bias;
  model.mu = mu;
  model.sd = sd;
  return model;
}

function oddsFor(p: SnapshotProtocol, m: OddsModel): number {
  const x = oddsFeatures(p, m);
  let z = m.bias;
  for (let j = 0; j < x.length; j++) z += (m.weights[j] * (x[j] - m.mu[j])) / m.sd[j];
  return clamp(sigmoid(z), 0.01, 0.99);
}

interface BacktestStats {
  medianAbs: number;
  within2Pct: number;
  within3Pct: number;
  meanAbs: number;
  rmse: number;
}

function backtestStats(errors: number[]): BacktestStats {
  const abs = errors.map((e) => Math.abs(e));
  const n = errors.length;
  const share = (limit: number) =>
    n === 0 ? 0 : (abs.filter((a) => a < limit).length / n) * 100;
  return {
    medianAbs: median(abs),
    within2Pct: share(Math.log(2)),
    within3Pct: share(Math.log(3)),
    meanAbs: mean(abs),
    rmse: Math.sqrt(mean(errors.map((e) => e * e))),
  };
}

function backtestRow(method: string, errors: number[]) {
  const s = backtestStats(errors);
  return {
    method,
    median_abs_log_error: round4(s.medianAbs),
    within_2x_pct: round1(s.within2Pct),
    within_3x_pct: round1(s.within3Pct),
    mean_abs_log_error: round4(s.meanAbs),
    rmse: round4(s.rmse),
  };
}

function conformalQ(pool: number[], level: number): number {
  if (pool.length === 0) return 0;
  const s = sortedCopy(pool);
  const idx = clamp(Math.min(s.length, Math.ceil((s.length + 1) * level)) - 1, 0, s.length - 1);
  return s[idx];
}

function quartileIndex(tvl: number, cuts: number[]): number {
  if (tvl <= cuts[0]) return 0;
  if (tvl <= cuts[1]) return 1;
  if (tvl <= cuts[2]) return 2;
  return 3;
}

interface Calibration {
  fit: ModelFit;
  live: SnapshotProtocol[];
  median_age_days: number;
  as_of_ms: number;
  loo_errors: number[];
  loo_predictions: number[];
  backtest: ReturnType<typeof backtestRow>[];
  conformal: Record<string, unknown>;
  families: Record<string, unknown>[];
  quartiles: Record<string, unknown>[];
  quartile_qs: { q50: number; q80: number }[];
  cuts: number[];
  family_loo_median: Map<string, number>;
  odds: OddsModel;
  odds_bins: Record<string, unknown>[];
}

export function calibrate(snapshot: Snapshot): Calibration {
  const asOfMs = parseDateMs(snapshot.as_of) ?? 0;
  const ages = snapshot.protocols
    .map((p) => ageDays(p, asOfMs))
    .filter((a): a is number => a !== null);
  const medianAgeDays = ages.length > 0 ? median(ages) : 365;
  const live = snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX',
  );
  const fit = fitModel(live);

  const looErrors: number[] = [];
  const looPredictions: number[] = [];
  const v2Errors: number[] = [];
  const flatErrors: number[] = [];
  const categoryErrors: number[] = [];
  for (let i = 0; i < live.length; i++) {
    const held = live[i];
    const mcap = held.mcap_usd as number;
    const rest = live.filter((_, j) => j !== i);
    const restFit = fitModel(rest);
    const raw = rawPower(held, restFit, medianAgeDays, asOfMs);
    looErrors.push(Math.log(raw / mcap));
    looPredictions.push(Math.max(1, Math.round(raw)));
    const v2Fit = fitModel(rest, median);
    v2Errors.push(Math.log(rawPower(held, v2Fit, medianAgeDays, asOfMs) / mcap));
    flatErrors.push(Math.log((held.tvl_usd * 0.25) / mcap));
    const cat = held.category ?? 'Other';
    const sameCategory = rest.filter((r) => (r.category ?? 'Other') === cat);
    const ratioPool =
      sameCategory.length >= 3
        ? sameCategory.map((r) => (r.mcap_usd as number) / r.tvl_usd)
        : rest.map((r) => (r.mcap_usd as number) / r.tvl_usd);
    const multiple = clamp(median(ratioPool), 0.04, 2.5);
    categoryErrors.push(Math.log((held.tvl_usd * multiple) / mcap));
  }

  const backtest = [
    backtestRow(
      'This radar v7: interquartile-mean intercepts, fixed configuration (value estimator unchanged from v3; v7 replaces the hand-set launch weight with fitted launch odds)',
      looErrors,
    ),
    {
      method: 'Research nested CV: interquartile-mean intercepts, configuration re-selected inside each fold',
      median_abs_log_error: RESEARCH.nested_median_abs_log_error,
      within_2x_pct: RESEARCH.nested_within_2x_pct,
      within_3x_pct: RESEARCH.nested_within_3x_pct,
      mean_abs_log_error: RESEARCH.nested_mean_abs_log_error,
      rmse: RESEARCH.nested_rmse,
    },
    backtestRow('v2: median intercepts, same folds', v2Errors),
    backtestRow('Flat 0.25 x TVL (the house starter multiple)', flatErrors),
    backtestRow('Per-category median multiple, no pooling or shrinkage', categoryErrors),
  ];

  // Conformal bands over TVL quartiles, with nested (leave-one-out) coverage.
  const liveTvls = live.map((p) => p.tvl_usd);
  const bounds = [0, 0.25, 0.5, 0.75, 1].map((q) => quantile(liveTvls, q));
  const cuts = bounds.slice(1, 4);
  const absResid = looErrors.map((e) => Math.abs(e));
  const quartileOf = live.map((p) => quartileIndex(p.tvl_usd, cuts));
  const q50 = conformalQ(absResid, 0.5);
  const q80 = conformalQ(absResid, 0.8);

  const cov50g: boolean[] = [];
  const cov80g: boolean[] = [];
  const cov50m: boolean[] = [];
  const cov80m: boolean[] = [];
  const width50g: number[] = [];
  const width80g: number[] = [];
  const width50m: number[] = [];
  const width80m: number[] = [];
  for (let i = 0; i < live.length; i++) {
    const globalPool = absResid.filter((_, j) => j !== i);
    let ownPool = absResid.filter((_, j) => j !== i && quartileOf[j] === quartileOf[i]);
    if (ownPool.length === 0) ownPool = globalPool;
    const g50 = conformalQ(globalPool, 0.5);
    const g80 = conformalQ(globalPool, 0.8);
    const m50 = conformalQ(ownPool, 0.5);
    const m80 = conformalQ(ownPool, 0.8);
    cov50g.push(absResid[i] <= g50);
    cov80g.push(absResid[i] <= g80);
    cov50m.push(absResid[i] <= m50);
    cov80m.push(absResid[i] <= m80);
    width50g.push(2 * g50);
    width80g.push(2 * g80);
    width50m.push(2 * m50);
    width80m.push(2 * m80);
  }
  const coveragePct = (flags: boolean[]) =>
    flags.length === 0 ? 0 : round1((flags.filter(Boolean).length / flags.length) * 100);
  const medianSpan = (widths: number[]) =>
    widths.length === 0 ? 0 : round1(Math.exp(median(widths)));

  const quartileQs: { q50: number; q80: number }[] = [];
  const quartileBands: Record<string, unknown>[] = [];
  const quartileStats: Record<string, unknown>[] = [];
  for (let qi = 0; qi < 4; qi++) {
    const idxs = live.map((_, i) => i).filter((i) => quartileOf[i] === qi);
    const pool = idxs.map((i) => absResid[i]);
    const band50 = pool.length > 0 ? conformalQ(pool, 0.5) : q50;
    const band80 = pool.length > 0 ? conformalQ(pool, 0.8) : q80;
    // Scoring bands use the published (round4) quantiles so the dashboard's
    // recomputation from printed q values reproduces the board exactly.
    quartileQs.push({ q50: round4(band50), q80: round4(band80) });
    const pick = (arr: boolean[]) => idxs.map((i) => arr[i]);
    const pickW = (arr: number[]) => idxs.map((i) => arr[i]);
    quartileBands.push({
      quartile: qi + 1,
      label: `Q${qi + 1}`,
      tvl_low: Math.round(bounds[qi]),
      tvl_high: Math.round(bounds[qi + 1]),
      live_samples: idxs.length,
      q50: round4(band50),
      q80: round4(band80),
      span50: round1(Math.exp(2 * band50)),
      span80: round1(Math.exp(2 * band80)),
      coverage50_global_pct: coveragePct(pick(cov50g)),
      coverage80_global_pct: coveragePct(pick(cov80g)),
      coverage50_quartile_pct: coveragePct(pick(cov50m)),
      coverage80_quartile_pct: coveragePct(pick(cov80m)),
      median_span50_global: medianSpan(pickW(width50g)),
      median_span80_global: medianSpan(pickW(width80g)),
      median_span50_quartile: medianSpan(pickW(width50m)),
      median_span80_quartile: medianSpan(pickW(width80m)),
    });
    const errs = idxs.map((i) => looErrors[i]);
    const stats = backtestStats(errs);
    quartileStats.push({
      label: `Q${qi + 1}`,
      tvl_low: Math.round(bounds[qi]),
      tvl_high: Math.round(bounds[qi + 1]),
      live_samples: idxs.length,
      loo_median_abs_log_error: round4(stats.medianAbs),
      loo_within_3x_pct: round1(stats.within3Pct),
    });
  }

  const conformal: Record<string, unknown> = {
    residuals: absResid.length,
    q50: round4(q50),
    q80: round4(q80),
    low_factor_50: round4(Math.exp(-q50)),
    high_factor_50: round4(Math.exp(q50)),
    low_factor_80: round4(Math.exp(-q80)),
    high_factor_80: round4(Math.exp(q80)),
    span50: round1(Math.exp(2 * q50)),
    span80: round1(Math.exp(2 * q80)),
    coverage50_global_pct: coveragePct(cov50g),
    coverage80_global_pct: coveragePct(cov80g),
    coverage50_quartile_pct: coveragePct(cov50m),
    coverage80_quartile_pct: coveragePct(cov80m),
    median_span50_global: medianSpan(width50g),
    median_span80_global: medianSpan(width80g),
    median_span50_quartile: medianSpan(width50m),
    median_span80_quartile: medianSpan(width80m),
    cuts,
    quartiles: quartileBands,
  };

  const familyErrors = new Map<string, number[]>();
  live.forEach((p, i) => {
    const fam = familyOf(p.category);
    const list = familyErrors.get(fam) ?? [];
    list.push(looErrors[i]);
    familyErrors.set(fam, list);
  });
  const familyLooMedian = new Map<string, number>();
  const families: Record<string, unknown>[] = [...fit.families.entries()].map(([fam, f]) => {
    const errs = familyErrors.get(fam) ?? [];
    const stats = backtestStats(errs);
    familyLooMedian.set(fam, stats.medianAbs);
    return {
      family: fam,
      live_samples: f.n,
      intercept_usd: f.intercept_usd,
      multiple_at_reference: round4(f.intercept_usd / MODEL.reference_tvl),
      multiple: round4(f.multiple),
      ratio_p25: round4(f.ratio_p25),
      ratio_p75: round4(f.ratio_p75),
      loo_median_abs_log_error: round4(stats.medianAbs),
      loo_within_3x_pct: round1(stats.within3Pct),
      loo_bias: round4(median(errs)),
    };
  });
  families.sort((a, b) => {
    const byN = (b.live_samples as number) - (a.live_samples as number);
    if (byN !== 0) return byN;
    return (a.family as string) < (b.family as string) ? -1 : 1;
  });

  const odds = fitOdds(snapshot, medianAgeDays, asOfMs);
  const oddsBins: Record<string, unknown>[] = [];
  for (const lo of [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4]) {
    const hi = lo + (lo < 0.2 ? 0.05 : 0.1);
    const sel = snapshot.protocols
      .map((p) => ({ o: oddsFor(p, odds), t: p.mcap_usd !== null && p.mcap_usd > 0 ? 1 : 0 }))
      .filter((r) => r.o >= lo && r.o < hi);
    if (sel.length > 0) {
      oddsBins.push({
        lo: round4(lo),
        hi: round4(hi),
        n: sel.length,
        mean_pred: round4(mean(sel.map((r) => r.o))),
        obs_rate: round4(mean(sel.map((r) => r.t))),
      });
    }
  }

  return {
    fit,
    live,
    median_age_days: medianAgeDays,
    as_of_ms: asOfMs,
    loo_errors: looErrors,
    loo_predictions: looPredictions,
    backtest,
    conformal,
    families,
    quartiles: quartileStats,
    quartile_qs: quartileQs,
    cuts,
    family_loo_median: familyLooMedian,
    odds,
    odds_bins: oddsBins,
  };
}

// ------------------------------------------------------------------- signals

function signalsFor(
  p: SnapshotProtocol,
  age: number | null,
  onWatchlist: boolean,
  floorUsd: number,
): string[] {
  const signals: string[] = [];
  if (age === null) {
    signals.push('Listing date is not recorded, so age-based eligibility signals cannot be checked.');
  } else if (age >= 1095) {
    signals.push(`Listed ${Math.floor(age / 365)} years ago, a long operating history for a tokenless protocol.`);
  } else if (age >= 365) {
    signals.push('Listed over a year ago, past the typical first-year survival window.');
  } else if (age >= 180) {
    signals.push('Listed within the last year, still in its first operating cycle.');
  } else {
    signals.push(`Listed only ${age} days ago, so the protocol is young and its TVL is unseasoned.`);
  }
  if (p.change_7d === null) {
    signals.push('No 7-day TVL change is reported in the snapshot.');
  } else if (p.change_7d >= 8) {
    signals.push(`TVL grew ${fmtPct(p.change_7d)} in 7 days, a strong short-term inflow.`);
  } else if (p.change_7d <= -8) {
    signals.push(`TVL fell ${fmtPct(Math.abs(p.change_7d))} in 7 days, a sharp short-term outflow.`);
  } else {
    signals.push(`TVL moved ${fmtPct(p.change_7d)} in 7 days, broadly flat.`);
  }
  if (p.chains.length >= 4) {
    signals.push(`Live on ${p.chains.length} chains, so farming can use whichever chain is cheapest for gas.`);
  } else if (p.chains.length >= 2) {
    signals.push(`Live on ${p.chains.length} chains (${p.chains.join(', ')}).`);
  } else if (p.chains.length === 1) {
    signals.push(`Single-chain protocol on ${p.chains[0]}, so gas costs follow that chain.`);
  } else {
    signals.push('No chain deployment is recorded in the snapshot.');
  }
  if (onWatchlist) {
    signals.push('On the curated watchlist of tokenless protocols worth tracking.');
  } else if (p.tvl_usd >= floorUsd) {
    signals.push(`TVL clears the ${fmtUsd(floorUsd)} board floor but the protocol is not on the watchlist.`);
  } else {
    signals.push(`TVL sits below the ${fmtUsd(floorUsd)} board floor, an early-stage size.`);
  }
  return signals.slice(0, 4);
}

// ---------------------------------------------------------------- farm plans

function gasTier(chain: string): { setup: number; weekly: number; label: string } {
  if (chain === 'Ethereum') return { setup: 12, weekly: 4, label: 'Ethereum mainnet gas' };
  if (chain === 'Solana') return { setup: 1, weekly: 0.2, label: 'Solana fees' };
  return { setup: 2, weekly: 0.5, label: 'L2 gas' };
}

function capitalFor(tvl: number): number {
  if (tvl >= 2_000_000_000) return 400;
  if (tvl >= 500_000_000) return 250;
  if (tvl >= 100_000_000) return 150;
  if (tvl >= 25_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 60;
  if (age < 180) return 90;
  if (age < 365) return 75;
  if (age < 730) return 60;
  return 45;
}

interface CategoryActions {
  core: string;
  second: string;
  rotation: string;
}

function categoryActions(p: SnapshotProtocol, chain: string): CategoryActions {
  const cat = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (cat.includes('prediction')) {
    return {
      core: `Take a small position in one of ${name}'s most liquid markets and let it settle rather than flipping it`,
      second: 'Take a second small position in a different market category in a later week',
      rotation: 'open one small position in a liquid market and let it settle',
    };
  }
  if (
    cat.includes('perpetual') ||
    cat.includes('derivative') ||
    cat.includes('option') ||
    cat.includes('basis')
  ) {
    return {
      core: `Deposit margin on ${name} and open a small hedged position (long spot against a short perp, or the closest equivalent), then close it cleanly`,
      second: 'Repeat one tiny hedged trade in a later week so activity is spread over time, not one burst',
      rotation: 'place one small hedged trade each week and close it the same day',
    };
  }
  if (cat.includes('lending') || cat.includes('cdp') || cat.includes('collateral')) {
    return {
      core: `Supply USDC to ${name}'s main lending market, borrow a small amount (about 20% of the supply) against it, and leave both legs open`,
      second: 'Add a second supplied asset or a second small borrow so the wallet shows more than one market surface',
      rotation: 'rotate between topping up supply, a small borrow, and a partial repay',
    };
  }
  if (cat.includes('curator') || cat.includes('allocator') || cat.includes('vault')) {
    return {
      core: `Deposit into ${name}'s flagship vault or strategy and hold the vault shares`,
      second: 'Make a second, smaller deposit a few weeks later instead of one lump sum',
      rotation: 'rotate between a small deposit top-up and harvesting or compounding rewards',
    };
  }
  if (cat.includes('stablecoin')) {
    return {
      core: `Mint or buy ${name}'s stablecoin and hold it in the wallet`,
      second: 'Use the stablecoin inside the app (a payment, swap, or savings feature) so the wallet shows real usage',
      rotation: 'rotate between minting a little more and using the stablecoin in-app',
    };
  }
  if (cat.includes('rwa')) {
    return {
      core: `Mint or buy ${name}'s yield-bearing asset and hold it through at least one distribution`,
      second: 'Claim or compound the first distribution instead of withdrawing it',
      rotation: 'claim or compound distributions and top up only from yield',
    };
  }
  if (cat.includes('insurance')) {
    return {
      core: `Buy a small cover policy on ${name} and hold it to expiry`,
      second: 'Renew the cover once so the wallet shows repeat, genuine usage',
      rotation: 'check the policy, extend or renew cover, and note the expiry date',
    };
  }
  if (cat.includes('bridge')) {
    return {
      core: `Bridge USDC to ${chain} through ${name} and use the funds on the far side (a swap or deposit)`,
      second: 'Bridge a smaller amount back in a later week, again using the funds after arrival',
      rotation: 'move a small amount across and back, using the funds on each side',
    };
  }
  if (cat.includes('staking') || cat.includes('restaking')) {
    return {
      core: `Stake through ${name} and keep the receipt token in the wallet`,
      second: 'Delegate or restake the position so it runs through a full reward cycle',
      rotation: 'claim or compound rewards and top up the stake slightly',
    };
  }
  if (
    cat.includes('dex') ||
    cat.includes('amm') ||
    cat.includes('yield') ||
    cat.includes('farm') ||
    cat.includes('liquidity')
  ) {
    return {
      core: `Add liquidity to ${name}'s deepest stablecoin or blue-chip pool and stake the LP position if staking is offered`,
      second: 'Make a handful of real swaps on different days, sized like a normal user rather than round numbers',
      rotation: 'rotate between a swap, an LP top-up, and claiming any accrued rewards',
    };
  }
  return {
    core: `Deposit into ${name}'s main product and leave the position in place`,
    second: 'Use a second feature of the product (a swap, vote, or settings action a real user would touch)',
    rotation: 'rotate between a small deposit top-up, a swap, and a governance vote where available',
  };
}

function farmStep(action: string, cost: string, time: string): string {
  const text = `${action} Cost: ${cost}. Time: ${time}.`.trim();
  return text.length > 600 ? `${text.slice(0, 596)}...` : text;
}

interface FarmPlan {
  steps: string[];
  totals: Record<string, unknown>;
}

function buildFarmPlan(
  p: SnapshotProtocol,
  implied: number,
  age: number | null,
  ageForModel: number,
  launchOdds: number,
): FarmPlan {
  const chain = p.chains[0] ?? 'its main chain';
  const gas = gasTier(chain);
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const holdWeeks = hold / 7;
  const weeks = Math.max(3, Math.round(hold / 7));
  const gasDrag = round2(gas.setup + gas.weekly * holdWeeks);
  const weeklyGas = round2(gas.weekly * holdWeeks);

  let eligibility = 0.55 + 0.2 * (Math.min(Math.max(ageForModel, 0), 365) / 365);
  if (p.chains.length >= 3) eligibility += 0.1;
  if (p.change_7d !== null && p.change_7d > 100) eligibility -= 0.15;
  eligibility = clamp(eligibility, 0.35, 0.9);

  // Fitted launch odds (v7): logistic model on the snapshot's traded record,
  // replacing the v6 hand-set launch weight. See ODDS_RESEARCH.
  const launch = launchOdds;

  const tierDefs = [
    { name: 'Starter', capital_usd: Math.max(25, Math.round(capital / 4)), weekly_minutes: 10 },
    { name: 'Core', capital_usd: capital, weekly_minutes: 10 },
    { name: 'Committed', capital_usd: capital * 3, weekly_minutes: 15 },
  ];
  const tiers = tierDefs.map((t) => {
    const slippagePct = clamp(
      2.5 * Math.sqrt(t.capital_usd / Math.max(1, p.tvl_usd)),
      0.2,
      8,
    );
    const costs = gasDrag + (slippagePct / 100) * t.capital_usd;
    const grossFull =
      implied *
      (t.capital_usd / Math.max(1, FARM_PARTICIPATION * p.tvl_usd)) *
      eligibility *
      launch;
    const ev = grossFull * ALLOCATION_SHARE - costs;
    const breakeven = grossFull > 0 ? round1((costs / grossFull) * 100) : 999;
    return {
      name: t.name,
      capital_usd: t.capital_usd,
      gas_usd: gasDrag,
      weekly_minutes: t.weekly_minutes,
      gas_drag_usd: gasDrag,
      slippage_pct: round4(slippagePct),
      eligibility_probability: round4(eligibility),
      allocation_share: ALLOCATION_SHARE,
      launch_probability: round4(launch),
      breakeven_allocation_pct: breakeven,
      expected_value_usd: round2(ev),
      ev_per_dollar_week: round4(ev / (t.capital_usd * holdWeeks)),
    };
  });

  const actions = categoryActions(p, chain);
  const committed = tierDefs[2].capital_usd;
  const steps = [
    farmStep(
      `Create one fresh wallet for ${p.name} and write the seed phrase on paper, stored offline; fund it once with ${fmtUsd(capital + gasDrag + 5)} (${fmtUsd(capital)} Core capital + ${fmtUsd(gasDrag)} gas budget + $5 buffer) from a single source, since wallet age and a single funding trail read as genuine-user signals.`,
      `${fmtUsd(gas.setup)} setup gas on ${chain} (${gas.label})`,
      '10 minutes',
    ),
    farmStep(
      `${actions.core} with the Core capital of ${fmtUsd(capital)} on ${chain}; keep the position in this one wallet and save the confirmation for your log.`,
      `${fmtUsd(capital)} capital in position + ${fmtUsd(gas.setup)} setup gas`,
      '15 minutes to set up',
    ),
    farmStep(
      `${actions.second}. Keep amounts modest and human-sized rather than round numbers.`,
      `about ${fmtUsd(gas.weekly * 2)} in gas (two weeks of ${gas.label})`,
      '10 minutes',
    ),
    farmStep(
      `Repeat a small genuine touch once a week for ${weeks} weeks: ${actions.rotation}. Vary the weekday and the amount slightly each time, and keep everything in the same wallet — sybil filters typically remove clustered wallets funded from one source, so one consistent wallet is safer than several thin ones.`,
      `${fmtUsd(gas.weekly)} a week, ${fmtUsd(weeklyGas)} total`,
      '10 minutes a week',
    ),
    farmStep(
      `If ${p.name} announces points, read the weighting before spending more: if points scale with capital x days and size is capped, extend the hold before raising the tier. The tier EVs assume 10% of supply reaches farmers, weighted by this protocol's fitted launch odds of ${fmtPct(launch * 100)} (logistic model on the snapshot's traded record; held-out AUC 0.682) and ${fmtPct(eligibility * 100)} eligibility; your share is of farmed capital (the model assumes 10% of TVL farms), so a crowded farm dilutes it — the detail view's break-even allocation is the decision number.`,
      `nothing to check; optional step-up to Committed is ${fmtUsd(committed)}`,
      '15 minutes',
    ),
    farmStep(
      `Keep the main position in place for at least ${hold} days and log every transaction (date, action, amount, hash) in a simple note; steady, dated activity is what time-weighted distributions reward.`,
      `${fmtUsd(capital)} stays in position (not spent)`,
      `${hold} days of holding`,
    ),
    farmStep(
      'Kill criteria — exit and stop spending gas if TVL falls 30% in a week without a market-wide cause, the protocol is paused or exploited, or the team states there will be no community distribution.',
      'nothing to monitor; exiting early forfeits time weighting',
      '5 minutes a week',
    ),
    farmStep(
      `When claiming opens, reach the points or claim page only from ${p.name}'s own site or docs linked from its official channels — never from search ads, DMs, or lookalike links — and never pay a fee to claim.`,
      'none; a claim that asks for payment is a scam',
      '10 minutes',
    ),
  ];

  return {
    steps,
    totals: {
      capital_usd: capital,
      gas_usd: gasDrag,
      hold_days: hold,
      weekly_minutes: 10,
      tiers,
    },
  };
}

// ------------------------------------------------------------------- scoring

interface ScoredRow {
  slug: string;
  name: string;
  category: string;
  family: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  implied_low: number;
  implied_high: number;
  implied_p50_low: number;
  implied_p50_high: number;
  fdv_low: number;
  fdv_high: number;
  base_power_usd: number;
  base_linear_usd: number;
  effective_multiple: number;
  growth_multiplier: number;
  age_multiplier: number;
  confidence: number;
  evidence: number;
  launch_odds: number;
  expected_value_usd: number;
  signals: string[];
  farm_steps: string[];
  farm_totals: Record<string, unknown>;
}

function scoreProtocol(
  p: SnapshotProtocol,
  cal: Calibration,
  onWatchlist: boolean,
  floorUsd: number,
): ScoredRow {
  const { power, linear } = baseEstimates(p, cal.fit);
  const t = tiltsFor(p, cal.median_age_days, cal.as_of_ms);
  const implied = pricePower(p, cal.fit, cal.median_age_days, cal.as_of_ms);
  const qi = quartileIndex(p.tvl_usd, cal.cuts);
  const band = cal.quartile_qs[qi];
  const bandPair = (q: number) => {
    const low = clamp(Math.round(implied * Math.exp(-q)), 1, MAX_VALUE);
    let high = clamp(Math.round(implied * Math.exp(q)), 1, MAX_VALUE);
    if (high < low + 1) high = low + 1;
    return { low, high };
  };
  const b80 = bandPair(band.q80);
  const b50 = bandPair(band.q50);

  let evidence = 0;
  if (p.change_7d !== null) evidence += 40;
  if (p.listed_at !== null) evidence += 30;
  if (p.chains.length >= 2) evidence += 15;
  else if (p.chains.length === 1) evidence += 8;
  if (p.tvl_usd >= floorUsd) evidence += 15;
  else if (p.tvl_usd >= floorUsd / 5) evidence += 8;
  else evidence += 3;

  const family = familyOf(p.category);
  const fam = familyParams(cal.fit, family);
  const familyError = cal.family_loo_median.get(family) ?? cal.backtest[0].median_abs_log_error;
  const confidence = Math.round(
    clamp(
      30 +
        Math.min(30, fam.n * 1.5) +
        clamp(24 - familyError * 8, 0, 24) +
        evidence * 0.16,
      5,
      97,
    ),
  );

  const launchOdds = oddsFor(p, cal.odds);
  const farm = buildFarmPlan(p, implied, t.age_days, t.age_for_model, launchOdds);
  return {
    slug: p.slug,
    name: p.name,
    category: p.category ?? 'Other',
    family,
    chains: [...p.chains],
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    listed_at: p.listed_at,
    age_days: t.age_days,
    on_watchlist: onWatchlist,
    implied_value_usd: implied,
    implied_low: b80.low,
    implied_high: b80.high,
    implied_p50_low: b50.low,
    implied_p50_high: b50.high,
    fdv_low: Math.round(implied / 0.3),
    fdv_high: Math.round(implied / 0.15),
    base_power_usd: Math.max(1, Math.round(power)),
    base_linear_usd: Math.max(1, Math.round(linear)),
    effective_multiple: round4(implied / Math.max(1, p.tvl_usd)),
    growth_multiplier: round4(t.growth_multiplier),
    age_multiplier: round4(t.age_multiplier),
    confidence,
    evidence,
    launch_odds: round4(launchOdds),
    expected_value_usd: Math.round(implied * launchOdds),
    signals: signalsFor(p, t.age_days, onWatchlist, floorUsd),
    farm_steps: farm.steps,
    farm_totals: farm.totals,
  };
}

function coreTier(row: ScoredRow): Record<string, unknown> {
  const tiers = row.farm_totals.tiers as Record<string, unknown>[];
  return tiers[1];
}

// -------------------------------------------------------------------- board

export function buildRadar(snapshot: Snapshot) {
  const cal = calibrate(snapshot);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchSet = new Set(snapshot.watchlist.filter((s) => bySlug.has(s)));
  const chosen: string[] = [];
  const chosenSet = new Set<string>();
  for (const slug of snapshot.watchlist) {
    if (bySlug.has(slug) && !chosenSet.has(slug)) {
      chosen.push(slug);
      chosenSet.add(slug);
    }
  }
  for (const p of snapshot.protocols) {
    if (isRankable(p) && !chosenSet.has(p.slug)) {
      chosen.push(p.slug);
      chosenSet.add(p.slug);
    }
  }
  if (chosen.length < 100) {
    const remaining = snapshot.protocols
      .filter((p) => recordsNoToken(p) && !chosenSet.has(p.slug))
      .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
    for (const p of remaining) {
      if (chosen.length >= 100) break;
      chosen.push(p.slug);
      chosenSet.add(p.slug);
    }
  }

  const scored = chosen.map((slug) => {
    const p = bySlug.get(slug) as SnapshotProtocol;
    return scoreProtocol(p, cal, watchSet.has(slug), snapshot.floor_usd);
  });
  scored.sort(
    (a, b) =>
      b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
  );
  const n = scored.length;
  const efficiencyOrder = scored
    .map((row, i) => ({ i, ev: coreTier(row).ev_per_dollar_week as number, slug: row.slug }))
    .sort((a, b) => b.ev - a.ev || (a.slug < b.slug ? -1 : 1));
  const efficiency = new Array<number>(n);
  efficiencyOrder.forEach((entry, pos) => {
    efficiency[entry.i] = n <= 1 ? 100 : Math.round(100 * (1 - pos / (n - 1)));
  });
  const evOrder = scored
    .map((row, i) => ({ i, ev: row.expected_value_usd, slug: row.slug }))
    .sort((a, b) => b.ev - a.ev || (a.slug < b.slug ? -1 : 1));
  const evRank = new Array<number>(n);
  evOrder.forEach((entry, pos) => {
    evRank[entry.i] = pos + 1;
  });
  const rows = scored.map((row, i) => ({
    rank: i + 1,
    ...row,
    percentile: n <= 1 ? 100 : Math.round(100 * (1 - i / (n - 1))),
    farm_efficiency: efficiency[i],
    ev_rank: evRank[i],
  }));

  const liveIndex = new Map(cal.live.map((p, i) => [p.slug, i]));
  const liveRows = [...cal.live]
    .sort(
      (a, b) =>
        (b.mcap_usd as number) - (a.mcap_usd as number) || b.tvl_usd - a.tvl_usd,
    )
    .slice(0, 30)
    .map((p) => {
      const i = liveIndex.get(p.slug) as number;
      const predicted = cal.loo_predictions[i];
      const mcap = p.mcap_usd as number;
      return {
        slug: p.slug,
        name: p.name,
        category: p.category ?? 'Other',
        family: familyOf(p.category),
        chains: [...p.chains],
        tvl_usd: p.tvl_usd,
        mcap_usd: mcap,
        ratio: round4(mcap / p.tvl_usd),
        change_7d: p.change_7d,
        loo_predicted_usd: predicted,
        loo_error_pct: round1((predicted / mcap - 1) * 100),
      };
    });

  const radar = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: MODEL,
    model_version: MODEL_VERSION,
    calibration: {
      live_samples: cal.live.length,
      size_exponent: round4(cal.fit.exponent),
      reference_tvl_usd: MODEL.reference_tvl,
      global_intercept_usd: cal.fit.global_intercept_usd,
      global_multiple: round4(cal.fit.global_multiple),
      median_age_days: cal.median_age_days,
      backtest: cal.backtest,
      conformal: cal.conformal,
      families: cal.families,
      quartiles: cal.quartiles,
      research: RESEARCH,
      odds: {
        model: 'logistic regression on snapshot figures (TVL, 7d growth, age, chains, category, interactions)',
        label: 'token already trades (market cap present)',
        protocols: ODDS_RESEARCH.protocols,
        traded: ODDS_RESEARCH.traded,
        nested_auc: ODDS_RESEARCH.nested_auc,
        nested_brier: ODDS_RESEARCH.nested_brier,
        base_brier: ODDS_RESEARCH.base_brier,
        replaced_weight_auc: ODDS_RESEARCH.heuristic_auc,
        replaced_weight_brier: ODDS_RESEARCH.heuristic_brier,
        calibration_bins: cal.odds_bins,
      },
    },
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    early_size: rows.filter((r) => !r.on_watchlist).length,
    live_size: cal.live.length,
    total_implied_usd: rows.reduce((sum, r) => sum + r.implied_value_usd, 0),
    rows,
    live: liveRows,
  };
  return { board: rows, radar };
}

export function boardIssue(
  board: ReturnType<typeof buildRadar>['board'],
  snapshot: Snapshot,
): string | null {
  if (board.length < 100 || board.length > 4000) {
    return `board must hold 100..4000 rows, holds ${board.length}`;
  }
  const slugs = new Set<string>();
  for (const row of board) {
    if (slugs.has(row.slug)) return `duplicate board slug: ${row.slug}`;
    slugs.add(row.slug);
  }
  const protocolSlugs = new Set(snapshot.protocols.map((p) => p.slug));
  for (const slug of snapshot.watchlist) {
    if (protocolSlugs.has(slug) && !slugs.has(slug)) {
      return `watchlist protocol missing from board: ${slug}`;
    }
  }
  for (let i = 0; i < board.length; i++) {
    if (board[i].rank !== i + 1) return `ranks must run 1..N; row ${i} has rank ${board[i].rank}`;
    if (i > 0 && board[i].implied_value_usd > board[i - 1].implied_value_usd) {
      return `implied value rises at rank ${board[i].rank}`;
    }
    const v = board[i].implied_value_usd;
    if (!Number.isSafeInteger(v) || v < 1 || v > MAX_VALUE) {
      return `implied value out of range at rank ${board[i].rank}: ${v}`;
    }
    const steps = board[i].farm_steps;
    if (steps.length < 3 || steps.length > 12) {
      return `farm steps must number 3..12 at rank ${board[i].rank}`;
    }
    for (const step of steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) {
        return `farm step length ${len} out of 20..600 at rank ${board[i].rank}`;
      }
    }
  }
  if (board.every((r) => r.implied_value_usd === board[0].implied_value_usd)) {
    return 'all implied values are equal';
  }
  return null;
}

export function dataScript(radar: unknown): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
