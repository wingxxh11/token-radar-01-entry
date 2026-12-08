// Token Radar model v5: one sealed DefiLlama snapshot in, one ranked board of pre-token protocols out.
//
// Pricing (unchanged since v3, proven on the snapshot's 119 live tokens before it is trusted):
//
//   implied = round( A_family x (tvl / 1e8)^b x growth_tilt x age_tilt )
//
// A_family is the family's implied market cap at $100M of TVL; b ~ 0.5 is a robust size exponent
// (big protocols trade at a lower market-cap-to-TVL ratio, so the multiple shrinks as TVL grows).
// DefiLlama categories are pooled into eight pricing families by what a token would claim on,
// because an aggregate of one or two live tokens is noise, not calibration. A_family aggregates
// the family's log residuals with the interquartile mean (the mean inside [Q1, Q3]): it keeps the
// median's robustness against ratio outliers while using the middle half of the data, and each
// family estimate is shrunk toward the global estimate in log space by its live sample (k = 4).
// The configuration is fixed, not re-selected on the reported backtest: a nested 5-fold study of
// 14 candidate estimators showed that selecting on the same leave-one-out numbers that get
// published inflates the edge, so the fixed configuration ships and both its plain leave-one-out
// numbers and the nested-selection numbers are published beside each other. A later audit of ~30
// recalibration candidates (kNN blending, segment-bias corrections, family-slope pooling,
// calibration hygiene, tilt refits, family-scaled bands) found none that beat this estimator on
// paired tests plus distribution-shift stress folds, so v5 does not touch it.
//
// Uncertainty is split-conformal, not folklore: leave-one-out residuals on the live tokens set
// 50% and 80% log-space bands, conditioned on the row's TVL quartile (a Mondrian band), because
// one global q covered the quartiles unevenly in nested measurement while quartile bands held
// ~80% in each quartile. Growth and age enter as bounded tilts (+/-20% and 0.90-1.10): they tilt
// a price, they do not make one.
//
// Farm economics (v5's change): each protocol gets eight concrete farm steps with costs and
// times, and three capital tiers with an expected value. v4's EV priced a position's pro-rata
// share of the whole implied value, which silently assumes 100% of a launch reaches farmers and
// that every protocol launches. v5 states the realism assumptions instead: a 10% community
// allocation share (large distributions have used 5-15% of supply), a launch scenario weight
// rising with age and size (a scenario dial, not a forecast), a farmed-capital denominator (10%
// of TVL assumed actively farming, so a crowded farm dilutes a position's share), and an
// eligibility probability for a genuinely farmed wallet. Each tier also states the allocation
// share it needs to break even, so a reader who disagrees with 10% can re-price the farm at a
// glance. Implied values and ranks are v4's exactly; only the farm layer moved.
//
// The board covers every slug in the snapshot's watchlist and adds every other pre-token protocol
// that passes the watchlist's own exclusions. Live-token protocols are never ranked; they appear
// in the calibration table and the live view with the model's leave-one-out prediction beside
// their market cap. No protocol name is ever special-cased: the same function scores every row,
// and every constant ships in data.js for audit.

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

export interface ModelParams {
  growth_weight: number;
  growth_scale: number;
  growth_floor: number;
  growth_cap: number;
  age_center: number;
  age_span: number;
  age_tau_days: number;
  shrink_k: number;
  ratio_min: number;
  ratio_max: number;
  multiple_min: number;
  multiple_max: number;
  exponent_min: number;
  exponent_max: number;
  reference_tvl: number;
}

export const MODEL: ModelParams = {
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

export const MODEL_VERSION = 'radar-conformal-5';

export interface FamilyCalibration {
  family: string;
  live_samples: number;
  intercept_usd: number;
  multiple_at_reference: number;
  ratio_p25: number;
  ratio_p75: number;
  loo_median_abs_log_error: number;
  loo_within_3x_pct: number;
  loo_bias: number;
}

export interface BacktestRow {
  method: string;
  median_abs_log_error: number;
  within_2x_pct: number;
  within_3x_pct: number;
  mean_abs_log_error: number;
  rmse: number;
}

export interface QuartileBand {
  label: string;
  tvl_low_usd: number;
  tvl_high_usd: number;
  live_samples: number;
  q50: number;
  q80: number;
  span50: number;
  span80: number;
  nested_cov50_global_pct: number;
  nested_cov50_quartile_pct: number;
  nested_cov80_global_pct: number;
  nested_cov80_quartile_pct: number;
  nested_span50_global: number;
  nested_span50_quartile: number;
  nested_span80_global: number;
  nested_span80_quartile: number;
}

export interface ConformalBands {
  residuals: number;
  q50: number;
  q80: number;
  low50_factor: number;
  high50_factor: number;
  low80_factor: number;
  high80_factor: number;
  span50: number;
  span80: number;
  coverage50_pct: number;
  coverage80_pct: number;
  global_coverage50_pct: number;
  global_coverage80_pct: number;
  global_span50_median: number;
  global_span80_median: number;
  quartile_span50_median: number;
  quartile_span80_median: number;
  cuts: number[];
  quartiles: QuartileBand[];
}

export interface QuartileStat {
  label: string;
  tvl_low_usd: number;
  tvl_high_usd: number;
  live_samples: number;
  median_abs_log_error: number;
  within_3x_pct: number;
}

export interface ResearchNotes {
  nested_median_abs_log_error: number;
  nested_within_2x_pct: number;
  nested_within_3x_pct: number;
  nested_mean_abs_log_error: number;
  nested_rmse: number;
  v2_nested_median_abs_log_error: number;
  paired_median_improvement: number;
  paired_ci_low: number;
  paired_ci_high: number;
  paired_wins: number;
  paired_losses: number;
  mondrian_coverage_pct: number;
  rejected: { method: string; median_abs_log_error: number; within_3x_pct: number }[];
}

export interface Calibration {
  live_samples: number;
  global_intercept_usd: number;
  global_multiple: number;
  size_exponent: number;
  blend_weight_power: number;
  families: FamilyCalibration[];
  quartiles: QuartileStat[];
  conformal: ConformalBands;
  backtest: BacktestRow[];
  research: ResearchNotes;
  median_age_days: number;
}

export interface FarmTier {
  name: string;
  capital_usd: number;
  gas_usd: number;
  weekly_minutes: number;
  gas_drag_usd: number;
  slippage_pct: number;
  eligibility_probability: number;
  allocation_share: number;
  launch_probability: number;
  breakeven_allocation_pct: number;
  expected_value_usd: number;
  ev_per_dollar_week: number;
}

export interface FarmTotals {
  capital_usd: number;
  gas_usd: number;
  hold_days: number;
  weekly_minutes: number;
  tiers: FarmTier[];
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  family: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  implied_p50_low_usd: number;
  implied_p50_high_usd: number;
  fdv_low_usd: number;
  fdv_high_usd: number;
  base_power_usd: number;
  base_linear_usd: number;
  effective_multiple: number;
  growth_multiplier: number;
  age_multiplier: number;
  confidence: number;
  evidence: number;
  percentile: number;
  farm_efficiency: number;
  signals: string[];
  farm_steps: string[];
  farm_totals: FarmTotals;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  family: string;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
  change_7d: number | null;
  loo_predicted_usd: number;
  loo_error_pct: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelParams;
  model_version: string;
  calibration: Calibration;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  total_implied_usd: number;
  rows: BoardRow[];
  live: LiveRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const MAX_IMPLIED = 100_000_000_000_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** TVL quartile of a value under the live tokens' cuts; a value on a cut belongs to the lower quartile. */
export function quartileIndex(tvlUsd: number, cuts: number[]): number {
  return tvlUsd <= cuts[0]! ? 0 : tvlUsd <= cuts[1]! ? 1 : tvlUsd <= cuts[2]! ? 2 : 3;
}

/** Whole days from listed_at to as_of, clamped at zero; null when either date is missing or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether the protocol records no token at all: no market cap, no CoinGecko id, no symbol. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * Whether a pre-token protocol belongs on the board beyond the watchlist: the watchlist's own
 * exclusions, so a wrapped or staked product of a token that already trades is never ranked as
 * if its token were still to come. Watchlist slugs are always kept, whatever this says.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  for (const prefix of EXCHANGE_PREFIXES) if (p.name.startsWith(prefix)) return false;
  return true;
}

// ---------------------------------------------------------------- families

/**
 * Pricing families: DefiLlama categories pooled by what the token would claim on. A curator's
 * token and an allocator's token both price managed capital; a DEX token and a perps token both
 * price trading flow. Pooling is what makes a family aggregate a calibration instead of an anecdote.
 */
const FAMILY_BY_CATEGORY: Record<string, string> = {
  'Risk Curators': 'Curators & allocators',
  'Onchain Capital Allocator': 'Curators & allocators',
  'Yield Aggregator': 'Curators & allocators',
  'Liquidity Manager': 'Curators & allocators',
  'Curator': 'Curators & allocators',
  'Yield': 'Yield & farming',
  'Leveraged Farming': 'Yield & farming',
  'Farm': 'Yield & farming',
  'Dexs': 'Trading',
  'Derivatives': 'Trading',
  'Options': 'Trading',
  'Options Vault': 'Trading',
  'Prediction Market': 'Trading',
  'Basis Trading': 'Trading',
  'Perpetuals': 'Trading',
  'Lending': 'Credit',
  'CDP': 'Credit',
  'Collateral Management': 'Credit',
  'Collateral Markets': 'Credit',
  'Uncollateralized Lending': 'Credit',
  'CDP Manager': 'Credit',
  'RWA': 'RWA & stable',
  'Dual-Token Stablecoin': 'RWA & stable',
  'Stablecoin Wrapper': 'RWA & stable',
  'Stablecoin': 'RWA & stable',
  'Liquid Staking': 'Staking',
  'Liquid Restaking': 'Staking',
  'Restaking': 'Staking',
  'Staking Pool': 'Staking',
  'Bridge': 'Bridges',
  'Canonical Bridge': 'Bridges',
  'Cross Chain Bridge': 'Bridges',
};

export function familyOf(p: SnapshotProtocol): string {
  return FAMILY_BY_CATEGORY[p.category ?? ''] ?? 'Other protocols';
}

// ---------------------------------------------------------------- statistics

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Linear-interpolation quantile (the numpy default): the definition the calibration study measured with. */
function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo]! + (pos - lo) * (sorted[hi]! - sorted[lo]!);
}

/**
 * Interquartile mean: the mean of the values inside [Q1, Q3]. It keeps the median's robustness
 * against ratio outliers while using the middle half of the sample, which is where the
 * calibration signal lives in families of 8-22 live tokens. Falls back to the median at three
 * or fewer values.
 */
function interquartileMean(values: number[]): number {
  if (values.length <= 3) return median(values);
  const q1 = quantile(values, 0.25);
  const q3 = quantile(values, 0.75);
  const middle = values.filter((v) => v >= q1 && v <= q3);
  return middle.length > 0 ? middle.reduce((s, v) => s + v, 0) / middle.length : median(values);
}

/** Shrink a family estimate toward the global one in log space, by live sample size. */
function shrinkLog(familyEstimate: number, globalEstimate: number, samples: number, k: number): number {
  if (samples <= 0 || !(familyEstimate > 0)) return globalEstimate;
  const w = samples / (samples + k);
  return Math.exp(w * Math.log(familyEstimate) + (1 - w) * Math.log(globalEstimate));
}

/** Robust log-log slope of market cap on TVL (Huber IRLS), clamped to the published range. */
function sizeExponent(live: SnapshotProtocol[], model: ModelParams): number {
  const logRef = Math.log(model.reference_tvl);
  const pts = live.map((p) => [Math.log(p.tvl_usd) - logRef, Math.log(p.mcap_usd!)] as const);
  let b = 0.6;
  let a = 0;
  for (let iter = 0; iter < 16; iter++) {
    const weights = pts.map(([x, y]) => Math.min(1, 1.5 / Math.max(0.3, Math.abs(y - (a + b * x)))));
    const sw = weights.reduce((s, w) => s + w, 0);
    const mx = pts.reduce((s, [x], i) => s + weights[i]! * x, 0) / sw;
    const my = pts.reduce((s, [, y], i) => s + weights[i]! * y, 0) / sw;
    const denom = pts.reduce((s, [x], i) => s + weights[i]! * (x - mx) ** 2, 0);
    if (denom <= 0) break;
    b = pts.reduce((s, [x, y], i) => s + weights[i]! * (x - mx) * (y - my), 0) / denom;
    a = my - b * mx;
  }
  return clamp(b, model.exponent_min, model.exponent_max);
}

interface FamilyFit {
  family: string;
  samples: number;
  intercept: number;
  multiple: number;
  ratioP25: number;
  ratioP75: number;
}

interface Fit {
  exponent: number;
  globalIntercept: number;
  globalMultiple: number;
  families: Map<string, FamilyFit>;
}

/**
 * Fit the estimators on a live set: family intercepts for the power law, family multiples for the
 * linear contrast base. Intercepts aggregate log residuals with the interquartile mean; the
 * `aggregate` switch exists so the backtest can refit the v2 median variant on the same folds
 * and publish the comparison instead of asserting it.
 */
function fitModel(live: SnapshotProtocol[], model: ModelParams, aggregate: (values: number[]) => number = interquartileMean): Fit {
  const logRef = Math.log(model.reference_tvl);
  const exponent = sizeExponent(live, model);
  const winsor = (p: SnapshotProtocol): number => clamp(p.mcap_usd! / p.tvl_usd, model.ratio_min, model.ratio_max);
  const residual = (p: SnapshotProtocol): number => Math.log(p.mcap_usd!) - exponent * (Math.log(p.tvl_usd) - logRef);
  const globalIntercept = aggregate(live.map(residual));
  const globalMultiple = clamp(median(live.map(winsor)), model.multiple_min, model.multiple_max);
  const byFamily = new Map<string, SnapshotProtocol[]>();
  for (const p of live) {
    const f = familyOf(p);
    const list = byFamily.get(f);
    if (list) list.push(p);
    else byFamily.set(f, [p]);
  }
  const families = new Map<string, FamilyFit>();
  for (const [family, members] of byFamily) {
    const ratios = members.map(winsor);
    families.set(family, {
      family,
      samples: members.length,
      intercept: shrinkLog(Math.exp(aggregate(members.map(residual))), Math.exp(globalIntercept), members.length, model.shrink_k),
      multiple: clamp(shrinkLog(median(ratios), globalMultiple, members.length, model.shrink_k), model.multiple_min, model.multiple_max),
      ratioP25: quantile(ratios, 0.25),
      ratioP75: quantile(ratios, 0.75),
    });
  }
  return { exponent, globalIntercept, globalMultiple, families };
}

function familyFit(fit: Fit, family: string): FamilyFit {
  return (
    fit.families.get(family) ?? {
      family,
      samples: 0,
      intercept: Math.exp(fit.globalIntercept),
      multiple: fit.globalMultiple,
      ratioP25: fit.globalMultiple,
      ratioP75: fit.globalMultiple,
    }
  );
}

/** The two base estimates for one protocol under a fit, before tilts. */
function baseEstimates(p: SnapshotProtocol, fit: Fit, model: ModelParams): { power: number; linear: number } {
  const ff = familyFit(fit, familyOf(p));
  const power = ff.intercept * Math.exp(fit.exponent * (Math.log(p.tvl_usd) - Math.log(model.reference_tvl)));
  const linear = p.tvl_usd * ff.multiple;
  return { power, linear };
}

function tilts(p: SnapshotProtocol, snapshot: Snapshot, medianAgeDays: number, model: ModelParams): { growthMult: number; ageMult: number; age: number | null } {
  const age = ageDays(snapshot.as_of, p.listed_at);
  const growth = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthMult = 1 + model.growth_weight * Math.tanh(growth / model.growth_scale);
  const ageForModel = age ?? medianAgeDays;
  const ageMult = model.age_center + model.age_span * (1 - Math.exp(-Math.max(0, ageForModel) / model.age_tau_days));
  return { growthMult, ageMult, age };
}

/** Apply the tilts to the size-adjusted base: the one pricing formula, used everywhere. */
function pricePower(power: number, growthMult: number, ageMult: number): number {
  return clamp(Math.round(power * growthMult * ageMult), 1, MAX_IMPLIED);
}

// ---------------------------------------------------------------- calibration + backtest

function backtestStats(errors: number[]): { medianAbs: number; within2: number; within3: number; meanAbs: number; rmse: number } {
  const abs = errors.map(Math.abs);
  const n = Math.max(1, errors.length);
  return {
    medianAbs: median(abs),
    within2: errors.filter((e) => Math.abs(e) < Math.log(2)).length / n,
    within3: errors.filter((e) => Math.abs(e) < Math.log(3)).length / n,
    meanAbs: abs.reduce((s, v) => s + v, 0) / n,
    rmse: Math.sqrt(errors.reduce((s, v) => s + v * v, 0) / n),
  };
}

function backtestRow(method: string, stats: ReturnType<typeof backtestStats>): BacktestRow {
  return {
    method,
    median_abs_log_error: round4(stats.medianAbs),
    within_2x_pct: Math.round(stats.within2 * 1000) / 10,
    within_3x_pct: Math.round(stats.within3 * 1000) / 10,
    mean_abs_log_error: round4(stats.meanAbs),
    rmse: round4(stats.rmse),
  };
}

/**
 * The nested-selection study behind v3 (measured offline, nested 5-fold on the same 119 live
 * tokens): 14 candidate estimators were compared with selection nested inside the evaluation, so
 * the numbers below carry no selection optimism. The shipped configuration is the fixed
 * interquartile-mean model; its plain leave-one-out numbers are recomputed live in calibrate().
 */
const RESEARCH: ResearchNotes = {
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

/**
 * Calibrate on the live set under the fixed configuration and prove it by leave-one-out
 * backtest: every live token is priced by a model fitted without it, so the published error is
 * the error a reader should expect on a protocol the model has never priced. The same folds
 * refit the v2 median-intercept variant, the house's flat 0.25 multiple and a per-category
 * median, so the table compares like with like. The conformal bands come from those residuals,
 * conditioned on TVL quartile.
 */
export function calibrate(snapshot: Snapshot, model: ModelParams = MODEL): { calibration: Calibration; fit: Fit; looPredictions: Map<string, number> } {
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX');
  const ages: number[] = [];
  for (const p of snapshot.protocols) {
    const age = ageDays(snapshot.as_of, p.listed_at);
    if (age !== null) ages.push(age);
  }
  const medianAgeDays = ages.length > 0 ? median(ages) : 365;
  const fit = fitModel(live, model);

  const looRaw = new Map<string, number>();
  const looRawV2 = new Map<string, number>();
  const flatErrors: number[] = [];
  const categoryErrors: number[] = [];
  for (const held of live) {
    const rest = live.filter((q) => q.slug !== held.slug);
    const t = tilts(held, snapshot, medianAgeDays, model);
    const power = baseEstimates(held, fitModel(rest, model), model).power;
    looRaw.set(held.slug, power * t.growthMult * t.ageMult);
    const powerV2 = baseEstimates(held, fitModel(rest, model, median), model).power;
    looRawV2.set(held.slug, powerV2 * t.growthMult * t.ageMult);
    flatErrors.push(Math.log((held.tvl_usd * 0.25) / held.mcap_usd!));
    const sameCategory = rest.filter((q) => (q.category ?? 'Other') === (held.category ?? 'Other'));
    const categoryMultiple =
      sameCategory.length >= 3
        ? clamp(median(sameCategory.map((q) => q.mcap_usd! / q.tvl_usd)), 0.04, 2.5)
        : clamp(median(rest.map((q) => q.mcap_usd! / q.tvl_usd)), 0.04, 2.5);
    categoryErrors.push(Math.log((held.tvl_usd * categoryMultiple) / held.mcap_usd!));
  }
  const looErrors = live.map((p) => ({ p, err: Math.log(looRaw.get(p.slug)! / p.mcap_usd!) }));
  const v3Stats = backtestStats(looErrors.map((e) => e.err));
  const v2Stats = backtestStats(live.map((p) => Math.log(looRawV2.get(p.slug)! / p.mcap_usd!)));
  const looPredictions = new Map([...looRaw.entries()].map(([slug, v]) => [slug, Math.max(1, Math.round(v))]));

  // Split-conformal bands: q(level) is the ceil((n+1) x level)-th smallest absolute residual,
  // conditioned on the TVL quartile; published coverage is nested (every token judged by a band
  // built from other tokens' residuals only), for the quartile bands and the global band alike.
  const tvls = live.map((p) => p.tvl_usd);
  const bounds = [0, 0.25, 0.5, 0.75, 1].map((q) => quantile(tvls, q));
  const cuts = [bounds[1]!, bounds[2]!, bounds[3]!];
  const absResid = looErrors.map((e) => Math.abs(e.err));
  const quartileOf = looErrors.map((e) => quartileIndex(e.p.tvl_usd, cuts));
  const conformalQFrom = (pool: number[], level: number): number => {
    const sorted = [...pool].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length, Math.ceil((sorted.length + 1) * level)) - 1]!;
  };
  const q50 = conformalQFrom(absResid, 0.5);
  const q80 = conformalQFrom(absResid, 0.8);
  const quartilePools: number[][] = [0, 1, 2, 3].map((qi) => absResid.filter((_, i) => quartileOf[i] === qi));
  const nested = looErrors.map((e, i) => {
    const qi = quartileOf[i]!;
    const globalPool = absResid.filter((_, j) => j !== i);
    const ownPool = absResid.filter((_, j) => j !== i && quartileOf[j] === qi);
    const pool = ownPool.length > 0 ? ownPool : globalPool;
    const g50 = conformalQFrom(globalPool, 0.5);
    const g80 = conformalQFrom(globalPool, 0.8);
    const m50 = conformalQFrom(pool, 0.5);
    const m80 = conformalQFrom(pool, 0.8);
    return {
      qi,
      cov50g: absResid[i]! <= g50,
      cov80g: absResid[i]! <= g80,
      cov50m: absResid[i]! <= m50,
      cov80m: absResid[i]! <= m80,
      w50g: 2 * g50,
      w80g: 2 * g80,
      w50m: 2 * m50,
      w80m: 2 * m80,
    };
  });
  const covPct = (flags: boolean[]): number => round1((flags.filter(Boolean).length / Math.max(1, flags.length)) * 100);
  const medianSpan = (widths: number[]): number => round1(Math.exp(median(widths)));
  const quartileBands: QuartileBand[] = [0, 1, 2, 3].map((qi) => {
    const members = nested.filter((n) => n.qi === qi);
    const pool = quartilePools[qi]!;
    const qq50 = pool.length > 0 ? conformalQFrom(pool, 0.5) : q50;
    const qq80 = pool.length > 0 ? conformalQFrom(pool, 0.8) : q80;
    return {
      label: `Q${qi + 1}`,
      tvl_low_usd: Math.round(bounds[qi]!),
      tvl_high_usd: Math.round(bounds[qi + 1]!),
      live_samples: pool.length,
      q50: round4(qq50),
      q80: round4(qq80),
      span50: round1(Math.exp(2 * qq50)),
      span80: round1(Math.exp(2 * qq80)),
      nested_cov50_global_pct: covPct(members.map((n) => n.cov50g)),
      nested_cov50_quartile_pct: covPct(members.map((n) => n.cov50m)),
      nested_cov80_global_pct: covPct(members.map((n) => n.cov80g)),
      nested_cov80_quartile_pct: covPct(members.map((n) => n.cov80m)),
      nested_span50_global: medianSpan(members.map((n) => n.w50g)),
      nested_span50_quartile: medianSpan(members.map((n) => n.w50m)),
      nested_span80_global: medianSpan(members.map((n) => n.w80g)),
      nested_span80_quartile: medianSpan(members.map((n) => n.w80m)),
    };
  });
  const conformal: ConformalBands = {
    residuals: absResid.length,
    q50: round4(q50),
    q80: round4(q80),
    low50_factor: round4(Math.exp(-q50)),
    high50_factor: round4(Math.exp(q50)),
    low80_factor: round4(Math.exp(-q80)),
    high80_factor: round4(Math.exp(q80)),
    span50: round1(Math.exp(2 * q50)),
    span80: round1(Math.exp(2 * q80)),
    coverage50_pct: covPct(nested.map((n) => n.cov50m)),
    coverage80_pct: covPct(nested.map((n) => n.cov80m)),
    global_coverage50_pct: covPct(nested.map((n) => n.cov50g)),
    global_coverage80_pct: covPct(nested.map((n) => n.cov80g)),
    global_span50_median: medianSpan(nested.map((n) => n.w50g)),
    global_span80_median: medianSpan(nested.map((n) => n.w80g)),
    quartile_span50_median: medianSpan(nested.map((n) => n.w50m)),
    quartile_span80_median: medianSpan(nested.map((n) => n.w80m)),
    cuts,
    quartiles: quartileBands,
  };

  const families: FamilyCalibration[] = [...fit.families.values()]
    .map((ff) => {
      const errs = looErrors.filter((e) => familyOf(e.p) === ff.family).map((e) => e.err);
      const stats = backtestStats(errs);
      return {
        family: ff.family,
        live_samples: ff.samples,
        intercept_usd: ff.intercept,
        multiple_at_reference: round4(ff.intercept / model.reference_tvl),
        ratio_p25: round4(ff.ratioP25),
        ratio_p75: round4(ff.ratioP75),
        loo_median_abs_log_error: round4(stats.medianAbs),
        loo_within_3x_pct: Math.round(stats.within3 * 1000) / 10,
        loo_bias: round4(median(errs)),
      };
    })
    .sort((a, b) => b.live_samples - a.live_samples || (a.family < b.family ? -1 : 1));

  const quartiles: QuartileStat[] = [0, 1, 2, 3].map((i) => {
    const members = looErrors.filter((_, j) => quartileOf[j] === i);
    const stats = backtestStats(members.map((e) => e.err));
    return {
      label: `Q${i + 1}`,
      tvl_low_usd: Math.round(bounds[i]!),
      tvl_high_usd: Math.round(bounds[i + 1]!),
      live_samples: members.length,
      median_abs_log_error: round4(stats.medianAbs),
      within_3x_pct: Math.round(stats.within3 * 1000) / 10,
    };
  });

  const calibration: Calibration = {
    live_samples: live.length,
    global_intercept_usd: Math.exp(fit.globalIntercept),
    global_multiple: round4(fit.globalMultiple),
    size_exponent: fit.exponent,
    blend_weight_power: 1,
    families,
    quartiles,
    conformal,
    backtest: [
      backtestRow('This radar v5: interquartile-mean intercepts, fixed configuration (estimator unchanged from v3; v5 changes farm economics only)', v3Stats),
      {
        method: 'Selection procedure, nested 5-fold (research measurement)',
        median_abs_log_error: RESEARCH.nested_median_abs_log_error,
        within_2x_pct: RESEARCH.nested_within_2x_pct,
        within_3x_pct: RESEARCH.nested_within_3x_pct,
        mean_abs_log_error: RESEARCH.nested_mean_abs_log_error,
        rmse: RESEARCH.nested_rmse,
      },
      backtestRow('v2: median intercepts, same folds', v2Stats),
      backtestRow('Flat 0.25 x TVL (the house starter multiple)', backtestStats(flatErrors)),
      backtestRow('Per-category median multiple, no pooling or shrinkage', backtestStats(categoryErrors)),
    ],
    research: RESEARCH,
    median_age_days: medianAgeDays,
  };
  return { calibration, fit, looPredictions };
}

// ---------------------------------------------------------------- scoring

export interface ScoreParts {
  implied: number;
  low: number;
  high: number;
  low50: number;
  high50: number;
  basePower: number;
  baseLinear: number;
  growthMult: number;
  ageMult: number;
  age: number | null;
  evidence: number;
  confidence: number;
}

/**
 * Score one protocol: the size-adjusted base with its tilts, the quartile-conditional conformal
 * bands, and a confidence grade. Per-family Mondrian bands stay rejected (8-22 residuals cannot
 * pin a quantile, and family-scaled bands measured invalid coverage in the v5 audit); family
 * differences surface through the confidence grade and the Method tab's per-family errors
 * instead of through the band width. Bands never move the rank: the implied value is the
 * estimator's, unchanged.
 */
export function scoreProtocol(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  calibration: Calibration,
  fit: Fit,
  model: ModelParams = MODEL,
): ScoreParts {
  const { power, linear } = baseEstimates(p, fit, model);
  const basePower = Math.max(1, Math.round(power));
  const baseLinear = Math.max(1, Math.round(linear));
  const t = tilts(p, snapshot, calibration.median_age_days, model);
  const implied = pricePower(power, t.growthMult, t.ageMult);
  const c = calibration.conformal;
  const band = c.quartiles[quartileIndex(p.tvl_usd, c.cuts)]!;
  const low = clamp(Math.round(implied * Math.exp(-band.q80)), 1, MAX_IMPLIED);
  const high = clamp(Math.round(implied * Math.exp(band.q80)), low + 1, MAX_IMPLIED);
  const low50 = clamp(Math.round(implied * Math.exp(-band.q50)), 1, MAX_IMPLIED);
  const high50 = clamp(Math.round(implied * Math.exp(band.q50)), low50 + 1, MAX_IMPLIED);
  let evidence = 0;
  if (p.change_7d !== null) evidence += 40;
  if (p.listed_at !== null) evidence += 30;
  evidence += p.chains.length >= 2 ? 15 : p.chains.length === 1 ? 8 : 0;
  evidence += p.tvl_usd >= snapshot.floor_usd ? 15 : p.tvl_usd >= snapshot.floor_usd / 5 ? 8 : 3;
  const fam = calibration.families.find((f) => f.family === familyOf(p));
  const familySamples = fam ? fam.live_samples : 0;
  const familyError = fam ? fam.loo_median_abs_log_error : calibration.backtest[0]!.median_abs_log_error;
  let confidence = 30;
  confidence += Math.min(30, familySamples * 1.5);
  confidence += clamp(24 - familyError * 8, 0, 24);
  confidence += evidence * 0.16;
  confidence = Math.round(clamp(confidence, 5, 97));
  return { implied, low, high, low50, high50, basePower, baseLinear, growthMult: t.growthMult, ageMult: t.ageMult, age: t.age, evidence, confidence };
}

/** Eligibility signals a farmer reads before committing capital, each derived from the snapshot record. */
export function signalsFor(p: SnapshotProtocol, age: number | null, onWatchlist: boolean, floorUsd: number): string[] {
  const signals: string[] = [];
  if (age !== null && age >= 1095) signals.push(`${(age / 365).toFixed(1)} years with no token on record: a long accumulation window, and the snapshot risk rises with age, so starting now beats waiting.`);
  else if (age !== null && age >= 365) signals.push(`${(age / 365).toFixed(1)} years tracked with no token on record: old enough to be a credible launch candidate, young enough that a points season may still be ahead.`);
  else if (age !== null && age < 180) signals.push(`Listed ${age} days ago: early, so activity now is cheap to stand out with, but the launch window is likely further away.`);
  else if (age === null) signals.push('No listing date on record: treat the timeline as unknown and size the position for a longer wait.');
  if (p.change_7d !== null && p.change_7d >= 8) signals.push(`TVL up ${p.change_7d.toFixed(1)}% in seven days: capital is arriving, which is when points programs usually start counting.`);
  else if (p.change_7d !== null && p.change_7d <= -8) signals.push(`TVL down ${Math.abs(p.change_7d).toFixed(1)}% in seven days: check whether the outflow is price or exits before adding capital.`);
  else if (p.change_7d !== null) signals.push(`TVL ${p.change_7d >= 0 ? 'up' : 'down'} ${Math.abs(p.change_7d).toFixed(1)}% in seven days: a stable base, so time in position matters more than timing the entry.`);
  if (p.chains.length >= 4) signals.push(`${p.chains.length} chains on record: farm on the cheapest chain the protocol supports and keep the position where gas stays trivial.`);
  else if (p.chains.length === 1) signals.push(`Single chain (${p.chains[0]}): one venue to learn, and no cheaper-chain alternative if gas spikes.`);
  if (onWatchlist) signals.push(`On the house watchlist at ${'$'}${(p.tvl_usd / 1e6).toFixed(0)}M TVL: large enough that a token, if issued, prices against real capital.`);
  else if (p.tvl_usd >= floorUsd) signals.push(`Clears the ${'$'}${(floorUsd / 1e6).toFixed(0)}M floor but sits outside the house watchlist rule, so the radar ranks it on the same pricing as every watchlist row: the watchlist is a floor, never a ceiling.`);
  else signals.push(`Below the ${'$'}${(floorUsd / 1e6).toFixed(0)}M watchlist floor: thinner competition for the same points, with more protocol risk to underwrite.`);
  return signals.slice(0, 4);
}

// ---------------------------------------------------------------- farm plans

/** Gas tier for a chain: Ethereum mainnet costs real money per action; L2s and Solana do not. */
function gasTier(chain: string): { setup: number; weekly: number; label: string } {
  if (chain === 'Ethereum') return { setup: 12, weekly: 4, label: 'Ethereum mainnet gas' };
  if (chain === 'Solana') return { setup: 1, weekly: 0.2, label: 'Solana fees' };
  return { setup: 2, weekly: 0.5, label: 'L2 gas' };
}

/** Core farming capital for one position, scaled to the protocol's size so the position registers. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 2_000_000_000) return 400;
  if (p.tvl_usd >= 500_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 25_000_000) return 100;
  return 50;
}

/** How long to keep the position live: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 60;
  if (age < 180) return 90;
  if (age < 365) return 75;
  if (age < 730) return 60;
  return 45;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The core qualifying action for a category, and a second surface to touch so the wallet reads as a user, not a snapshot. */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): { core: string; second: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return {
      core: `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it and repay it a week later, so the wallet shows both sides of the market`,
      second: `Supply a second asset, such as ETH, in a smaller size, because points programs usually weight distinct markets over one large deposit`,
    };
  }
  if (c.includes('dex') || c.includes('amm') || c.includes('yield') || c.includes('leveraged farm') || c.includes('farm')) {
    return {
      core: `Provide $${capital} of liquidity to ${name}'s deepest stable or blue-chip pool on ${chain} and stake the LP position if the app offers it`,
      second: `Make two or three real swaps through ${name} in different weeks, sized like a user rather than a wash trader, so the wallet shows trading as well as liquidity`,
    };
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options') || c.includes('basis')) {
    return {
      core: `Deposit $${capital} of USDC as margin on ${name}, open one small hedged position, and close it after a few days`,
      second: `Repeat one small trade each week and keep every position hedged or tiny, so fees stay the only cost and volume accrues over time`,
    };
  }
  if (c.includes('prediction')) {
    return {
      core: `Fund $${capital} and take one small position in a liquid market on ${name}, then let it settle instead of flipping it`,
      second: `Place one more small position in a different market category, because settled positions in several categories read as a real bettor`,
    };
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) {
    return {
      core: `Deposit $${capital} into a ${name} vault on ${chain} and keep the vault shares in the wallet; curator points, when they exist, usually weight capital multiplied by days held`,
      second: `Add a second, smaller deposit two weeks later so the wallet shows a returning depositor rather than a one-day snapshot`,
    };
  }
  if (c.includes('stable')) {
    return {
      core: `Mint or buy $${capital} of ${name}'s stable asset on ${chain} and hold it in the farming wallet`,
      second: `Use the stable asset once inside the app, such as staking it or paying it into a savings pool, so holding is paired with use`,
    };
  }
  if (c.includes('rwa')) {
    return {
      core: `Mint $${capital} of ${name}'s yield asset on ${chain} and hold it through at least one yield distribution`,
      second: `Claim or compound one yield payment so the wallet shows the full loop, not just a mint`,
    };
  }
  if (c.includes('insurance')) {
    return {
      core: `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active to its expiry`,
      second: `Renew or extend the cover once so the wallet shows continuous protection`,
    };
  }
  if (c.includes('bridge')) {
    return {
      core: `Bridge $${capital} of USDC to ${chain} through ${name} and use the funds in an app on the far side`,
      second: `Bridge a smaller amount back two weeks later so the wallet shows round-trip use`,
    };
  }
  if (c.includes('staking') || c.includes('restak')) {
    return {
      core: `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token in the wallet`,
      second: `Delegate or restake the receipt once if the app offers it, and keep the position through one reward cycle`,
    };
  }
  return {
    core: `Deposit $${capital} of USDC into ${name}'s main product on ${chain} and keep the position open`,
    second: `Use a second feature of ${name}, such as its swap, vote or referral page, so the wallet reads as a regular user`,
  };
}

/** The weekly rotation for a category: small, varied touches so the wallet reads as a returning user. */
function weeklyRotation(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'rotate a small supply top-up, a partial borrow and a repayment';
  if (c.includes('dex') || c.includes('amm') || c.includes('yield') || c.includes('leveraged farm') || c.includes('farm')) return 'rotate a small swap, an LP top-up and a rewards claim';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options') || c.includes('basis')) return 'open and close one tiny hedged trade, then leave the margin parked';
  if (c.includes('prediction')) return 'take one small position in a fresh market and let older ones settle';
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return 'add a small deposit one week and harvest or compound the next';
  if (c.includes('stable') || c.includes('rwa')) return 'mint or buy a little more one week and use it in the app the next';
  if (c.includes('insurance')) return 'check the cover still fits the position and extend it before expiry';
  if (c.includes('bridge')) return 'move a small amount across and back, using an app on the far side';
  if (c.includes('staking') || c.includes('restak')) return 'claim or compound rewards and top the stake up slightly';
  return 'rotate a small deposit, a swap or a vote through the app';
}

/** One farm step as a single string: the action, then its cost and time, held inside the gate's 20..600 characters. */
function stepString(action: string, cost: string, time: string): string {
  let s = `${action}. Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position open and check the protocol's own page.`;
  return s;
}

const money = (n: number): string => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`);

/**
 * Eligibility probability for a future distribution, from the protocol's own record: sustained
 * age and multi-chain presence raise it, a momentum spike lowers it (burst behaviour is what
 * sybil filters remove). A stated assumption, grounded in how Arbitrum- and LayerZero-style
 * allocations rewarded months of genuine activity; the dashboard labels it as one.
 */
function eligibilityProbability(p: SnapshotProtocol, age: number | null, medianAgeDays: number): number {
  const ageForModel = age ?? medianAgeDays;
  let prob = 0.55 + 0.2 * (Math.min(Math.max(0, ageForModel), 365) / 365);
  if (p.chains.length >= 3) prob += 0.1;
  if (p.change_7d !== null && p.change_7d > 100) prob -= 0.15;
  return clamp(prob, 0.35, 0.9);
}

/**
 * Stated realism assumptions for farm EV (v5). The v4 formula priced a position's pro-rata share
 * of the whole implied value, which silently assumes 100% of a launch reaches farmers and that
 * every protocol launches. v5 states both: a 10% community allocation share (the 5-15% range
 * large distributions have used; the detail view shows the pool at 5% and 15% too) and a launch
 * scenario weight rising with age and size. The weight is a scenario dial, not a launch
 * forecast: the board prices value as if a token existed, and EV additionally asks how much of
 * that value a farmer should count on. A position's share is of farmed capital, not TVL: the
 * model assumes 10% of TVL is actively farming, so share = capital / (10% of TVL). That
 * assumption cuts both ways and the detail view says so: thinner farming raises a position's
 * share, a crowded points farm dilutes it.
 */
export const ALLOCATION_SHARE = 0.1;
export const FARM_PARTICIPATION = 0.1;

function launchProbability(p: SnapshotProtocol, age: number | null, medianAgeDays: number): number {
  const ageForModel = age ?? medianAgeDays;
  let prob = 0.3 + 0.4 * (1 - Math.exp(-Math.max(0, ageForModel) / 548));
  if (p.tvl_usd >= 500_000_000) prob += 0.1;
  else if (p.tvl_usd >= 100_000_000) prob += 0.05;
  else if (p.tvl_usd < 25_000_000) prob -= 0.05;
  return clamp(prob, 0.2, 0.85);
}

/**
 * A protocol's farm plan: eight concrete steps derived from its own record (category, chains,
 * TVL, age), each with a cost and a time, plus three capital tiers carrying an expected value.
 * The plan is built for the sybil era: one genuine wallet, activity spread over weeks, distinct
 * product surfaces, and kill criteria, because post-LayerZero allocations reward sustained real
 * use and filter clustered wallets. Each tier's expected value is the position's share of the
 * stated community allocation (allocation share x capital over farmed capital), scaled by the
 * launch scenario weight and the eligibility probability, less gas drag and a slippage haircut;
 * each tier also states the allocation share it needs to break even. Farm efficiency ranks rows
 * by that expected value per dollar-week at the Core tier.
 */
export function farmPlan(p: SnapshotProtocol, age: number | null, implied: number, medianAgeDays: number): { steps: string[]; totals: FarmTotals } {
  const chain = chainOf(p);
  const gas = gasTier(chain);
  const capital = capitalFor(p);
  const starter = Math.max(25, Math.round(capital / 4));
  const committed = capital * 3;
  const hold = holdDaysFor(age);
  const weeks = Math.max(3, Math.round(hold / 7));
  const holdWeeks = hold / 7;
  const { core, second } = actionsFor(p, capital, chain);
  const weeklyGas = Math.round(gas.weekly * holdWeeks * 100) / 100;
  const gasDrag = Math.round((gas.setup + gas.weekly * holdWeeks) * 100) / 100;
  const eligibility = eligibilityProbability(p, age, medianAgeDays);
  const launch = launchProbability(p, age, medianAgeDays);
  const tier = (name: string, tierCapital: number, weeklyMinutes: number): FarmTier => {
    const slippagePct = clamp(2.5 * Math.sqrt(tierCapital / Math.max(1, p.tvl_usd)), 0.2, 8);
    const costs = gasDrag + (slippagePct / 100) * tierCapital;
    const grossAtFullAllocation = implied * (tierCapital / Math.max(1, FARM_PARTICIPATION * p.tvl_usd)) * eligibility * launch;
    const expectedValue = grossAtFullAllocation * ALLOCATION_SHARE - costs;
    const breakeven = grossAtFullAllocation > 0 ? (costs / grossAtFullAllocation) * 100 : 999;
    return {
      name,
      capital_usd: tierCapital,
      gas_usd: gasDrag,
      weekly_minutes: weeklyMinutes,
      gas_drag_usd: gasDrag,
      slippage_pct: round4(slippagePct),
      eligibility_probability: round4(eligibility),
      allocation_share: ALLOCATION_SHARE,
      launch_probability: round4(launch),
      breakeven_allocation_pct: Math.round(breakeven * 10) / 10,
      expected_value_usd: Math.round(expectedValue * 100) / 100,
      ev_per_dollar_week: round4(expectedValue / (tierCapital * holdWeeks)),
    };
  };
  const tiers: FarmTier[] = [tier('Starter', starter, 10), tier('Core', capital, 10), tier('Committed', committed, 15)];
  const steps = [
    stepString(
      `Create one wallet you will genuinely use for ${p.name}, write its seed phrase on paper, and fund it once with ${money(capital + gasDrag + 5)} so gas never forces a mid-farm top-up; wallet age and a single funding source are eligibility signals, so start this week even if the first deposit is small`,
      `${money(gas.setup)} of ${gas.label} for the first transactions`,
      '10 minutes',
    ),
    stepString(core, `${money(capital)} of capital at the Core tier (Starter ${money(starter)}, Committed ${money(committed)}) plus about ${money(gas.setup)} of ${gas.label}`, '15 minutes to set up'),
    stepString(second, `about ${money(gas.weekly * 2)} of ${gas.label}`, '10 minutes'),
    stepString(
      `Touch ${p.name} once a week for ${weeks} weeks: ${weeklyRotation(p)}. Vary the day and the amount the way a person would, and use one wallet for this protocol; clustered wallets with identical timing are exactly what sybil filters remove`,
      `about ${money(gas.weekly)} of ${gas.label} a week, ${money(weeklyGas)} in all`,
      '10 minutes a week',
    ),
    stepString(
      `If ${p.name} announces points, read its own weighting first: most programs pay for capital multiplied by days and cap the benefit of size, so extend the hold before raising the tier. The tier EVs assume 10% of supply reaches farmers, a ${Math.round(launch * 100)}% launch scenario weight and ${Math.round(eligibility * 100)}% eligibility for a wallet farmed this way; your share is of farmed capital (the model assumes 10% of TVL farms), so a crowded farm dilutes it - the detail view shows the allocation each tier needs to break even`,
      `no spend to check; the optional step-up is ${money(committed - capital)} of extra capital`,
      '15 minutes',
    ),
    stepString(
      `Keep the main position open for at least ${hold} days so the activity spans more than one snapshot window, and log every transaction with its date`,
      `the ${money(capital)} stays in the position; nothing else to spend`,
      `${hold} days`,
    ),
    stepString(
      `Exit early only on a kill signal: TVL falls more than 30% in a week without a market-wide cause, an exploit or pause is reported, or the team states no distribution is planned; otherwise a quiet week is not a reason to churn`,
      'no cost to monitor; exiting early forfeits the time weighting',
      '5 minutes a week to check',
    ),
    stepString(
      `When ${p.name} publishes a points or claim page, reach it only from the protocol's own site or docs, never from a search ad or a direct message, and never pay a fee to claim`,
      'no fee to check or claim; a claim that asks for payment is a scam',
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

// ---------------------------------------------------------------- the board

/** The ranked board: every watchlist slug plus every other rankable pre-token protocol, strongest first. */
export function buildBoard(snapshot: Snapshot, calibration: Calibration, fit: Fit, model: ModelParams = MODEL): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  if (chosen.size < 100) {
    const rest = snapshot.protocols
      .filter((p) => !chosen.has(p.slug) && recordsNoToken(p))
      .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
    for (const p of rest) {
      if (chosen.size >= 100) break;
      chosen.set(p.slug, p);
    }
  }
  const scored = [...chosen.values()].map((p) => ({ p, score: scoreProtocol(p, snapshot, calibration, fit, model) }));
  scored.sort((a, b) => b.score.implied - a.score.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const n = scored.length;
  const efficiencies = scored.map((s) => {
    const plan = farmPlan(s.p, s.score.age, s.score.implied, calibration.median_age_days);
    const core = plan.totals.tiers.find((t) => t.name === 'Core')!;
    return { slug: s.p.slug, plan, efficiency: core.ev_per_dollar_week };
  });
  const effBySlug = new Map(efficiencies.map((e) => [e.slug, e]));
  const effSorted = [...efficiencies].sort((a, b) => b.efficiency - a.efficiency);
  const effRank = new Map(effSorted.map((e, i) => [e.slug, n <= 1 ? 100 : Math.round(100 * (1 - i / (n - 1)))]));
  return scored.map((s, i) => {
    const eff = effBySlug.get(s.p.slug)!;
    const plan = eff.plan;
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      family: familyOf(s.p),
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.score.age,
      on_watchlist: watchlist.has(s.p.slug),
      implied_value_usd: s.score.implied,
      implied_low_usd: s.score.low,
      implied_high_usd: s.score.high,
      implied_p50_low_usd: s.score.low50,
      implied_p50_high_usd: s.score.high50,
      fdv_low_usd: Math.round(s.score.implied / 0.3),
      fdv_high_usd: Math.round(s.score.implied / 0.15),
      base_power_usd: s.score.basePower,
      base_linear_usd: s.score.baseLinear,
      effective_multiple: round4(s.score.implied / s.p.tvl_usd),
      growth_multiplier: round4(s.score.growthMult),
      age_multiplier: round4(s.score.ageMult),
      confidence: s.score.confidence,
      evidence: s.score.evidence,
      percentile: n <= 1 ? 100 : Math.round(100 * (1 - i / (n - 1))),
      farm_efficiency: effRank.get(s.p.slug) ?? 0,
      signals: signalsFor(s.p, s.score.age, watchlist.has(s.p.slug), snapshot.floor_usd),
      farm_steps: plan.steps,
      farm_totals: plan.totals,
    };
  });
}

/** The live-token protocols by market cap, each with the model's leave-one-out prediction beside the market's price. */
export function liveRows(snapshot: Snapshot, looPredictions: Map<string, number>, limit = 30): LiveRow[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, limit)
    .map((p) => {
      const predicted = looPredictions.get(p.slug) ?? p.mcap_usd!;
      return {
        slug: p.slug,
        name: p.name,
        category: p.category,
        family: familyOf(p),
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd!,
        ratio: round4(p.mcap_usd! / p.tvl_usd),
        change_7d: p.change_7d,
        loo_predicted_usd: predicted,
        loo_error_pct: Math.round(((predicted - p.mcap_usd!) / p.mcap_usd!) * 1000) / 10,
      };
    });
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelParams = MODEL): { board: BoardRow[]; radar: RadarData } {
  const { calibration, fit, looPredictions } = calibrate(snapshot, model);
  const board = buildBoard(snapshot, calibration, fit, model);
  const live = liveRows(snapshot, looPredictions);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    calibration,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.on_watchlist).length,
    live_size: live.length,
    total_implied_usd: board.reduce((sum, r) => sum + r.implied_value_usd, 0),
    rows: board,
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, distinct values, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `the board holds ${board.length} rows, under the gate's 100`;
  if (board.length > 4000) return `the board holds ${board.length} rows, over the gate's 4000`;
  const slugs = new Set<string>();
  for (const r of board) {
    if (slugs.has(r.slug)) return `${r.slug} appears twice`;
    slugs.add(r.slug);
  }
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > MAX_IMPLIED) return `${r.slug} has implied value ${r.implied_value_usd}`;
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  return null;
}

/** The dashboard's dataset as one script beside the page: no fetch, no network, same bytes every run. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
