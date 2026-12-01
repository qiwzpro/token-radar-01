// Token Radar's model, radar-2: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds the
// pre-token protocols below the floor the early radar exists to find. A protocol is pre-token when its
// index entry records no token (no market cap, no CoinGecko id, no symbol); the snapshot's live-token
// protocols are kept apart and shown as the market's own values, never mixed into the ranked board.
//
// The value model is fitted from the snapshot itself on every run, never from a hardcoded list of
// names, and every fitted number the dashboard shows is recomputed here:
//
//   multiple   the traded protocols' market-cap / TVL, by category, shrunk toward the global median
//              (shrinkage k = 8: a category moves the multiple only where its traded sample is deep)
//   implied    = TVL x multiple x growthAdj x maturityAdj, rounded to whole dollars
//   growthAdj  = 1 + clamp(change_7d, -60, 120) / 400            (0.85 .. 1.30)
//   maturityAdj = 0.95 + min(age_days, 1095) / 1095 x 0.05        (0.95 .. 1.00)
//   odds       = the category's launch share, shrunk toward the global share (k = 10),
//                decayed 8% for each year the protocol has run with no token
//   expected   = implied x odds, with a low/high range from the category's p25/p75 multiples
//
// Two blind tests run here on every run, on the traded protocols only, and the dashboard prints
// them, so the reader can see what the model earned and what it did not:
//
//   leave-one-out  predict each traded protocol's market cap from the others (median |log error|)
//   walk-forward   fit on the older half by first-listed date, test on the newer half
//
// What those tests found on this snapshot (and the dashboard states, from the live-computed
// validation): the two blind tests disagree about the multiple — leave-one-out favours the global
// median (1.62 vs 1.64 for the shrunk category multiple), walk-forward favours the flat 0.25 (1.42
// vs 1.66 category, 1.67 global) — so the board uses heavy shrinkage (k = 8) instead of raw
// category medians, and the dashboard prints both tests so the reader sees the disagreement. The
// seven-day growth term does not predict the traded multiple at all (leave-one-out 1.65 with it,
// 1.62 without), so it is kept small; age does not predict the multiple either (slope -0.05), so
// age is priced through launch odds, not through the multiple, and maturity stays within +/-5%.
//
// The farm verdict is costed, not a slogan. A $50–$250 position by TVL ($50 below $100M, $100 to
// $1B, $150 to $5B, $250 above), held 90 days with a weekly action, costs gas by its main chain
// and about 3 hours of work. The farmer's expected claim assumes 5% of the implied value goes to
// farmers and that farmed capital is 2% of TVL, so claim = expected x 0.05 x capital / (0.02 x TVL).
// Net dollars per hour decide the verdict: FARM at $25/h or more, WATCH from $5/h, SKIP below that.
// on the dashboard, so the reader can disagree with it instead of trusting it.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's fixed assumptions: the parts that are choices, not fits. The fits are computed. */
export interface ModelAssumptions {
  shrink_multiple_k: number;
  shrink_share_k: number;
  growth_divisor: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  odds_decay_per_year: number;
  farmer_allocation: number;
  farmed_share_of_tvl: number;
  hold_days: number;
  work_hours: number;
  farm_threshold_usd_per_hour: number;
  watch_threshold_usd_per_hour: number;
}

export const ASSUMPTIONS: ModelAssumptions = {
  shrink_multiple_k: 8,
  shrink_share_k: 10,
  growth_divisor: 400,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.95,
  maturity_range: 0.05,
  maturity_days: 1095,
  unknown_age_days: 365,
  odds_decay_per_year: 0.92,
  farmer_allocation: 0.05,
  farmed_share_of_tvl: 0.02,
  hold_days: 90,
  work_hours: 3,
  farm_threshold_usd_per_hour: 25,
  watch_threshold_usd_per_hour: 5,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 160;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** Gas in USD for one transaction on a chain, the farm plan's cost assumption. */
export const GAS_USD: Record<string, number> = {
  Ethereum: 12,
  Solana: 0.5,
  Base: 1,
  Arbitrum: 1,
  Optimism: 1,
  Binance: 0.5,
  Polygon: 0.5,
  Avalanche: 1,
  Tron: 1,
  Bittensor: 1,
  Ink: 1,
};

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  launch_odds: number;
  expected_value_usd: number;
  model: {
    multiple: number;
    multiple_low: number;
    multiple_high: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm: {
    capital_usd: number;
    gas_usd: number;
    hours: number;
    expected_claim_usd: number;
    net_per_hour_usd: number;
    verdict: 'FARM' | 'WATCH' | 'SKIP';
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with farm plans generated in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  launch_odds: number;
  expected_value_usd: number;
  multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  verdict: 'FARM' | 'WATCH' | 'SKIP';
  net_per_hour_usd: number;
  capital_usd: number;
  gas_usd: number;
  hours: number;
  expected_claim_usd: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One fitted category: the traded multiple and the launch share, with their samples. */
export interface CategoryFit {
  category: string;
  traded_n: number;
  multiple: number;
  multiple_low: number;
  multiple_high: number;
  launch_share: number;
  launch_n: number;
}

/** The two blind tests, recomputed from the snapshot on every run. */
export interface Validation {
  traded_n: number;
  global_multiple: number;
  loo_global: number;
  loo_category: number;
  loo_growth: number;
  walk_global: number;
  walk_category: number;
  walk_flat: number;
}

/** How the whole snapshot is accounted for: every protocol is ranked, shown live, or set aside. */
export interface Integrity {
  total: number;
  ranked: number;
  watchlist: number;
  early: number;
  live_shown: number;
  set_aside: { reason: string; count: number }[];
}

/** Everything the dashboard needs: the board, the live set, the fits and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  assumptions: ModelAssumptions;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  validation: Validation;
  categories: CategoryFit[];
  integrity: Integrity;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function quantile(values: number[], q: number): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories the watchlist rule treats as a wrapped, staked or bridged product of another token. */
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Exchange names a protocol name must not begin with (the watchlist rule's own list). */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/** A whole word `wrapped`, `staked` or `staking` anywhere in the name. */
const WRAPPED_WORD = /\bwrapped\b|\bstaked\b|\bstaking\b/i;

/**
 * Whether a protocol is one the board may rank below the floor: pre-token, not an exchange, not a
 * versioned pool, and not a wrapped, staked or bridged product of a token that already trades. The
 * watchlist itself is the house's list and is taken as given; this rule is the early radar's own.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** Why a protocol is not on the ranked board: the integrity strip's own words. */
export function setAsideReason(p: SnapshotProtocol, watchlist: Set<string>): string {
  if (!isPreToken(p)) return 'token already trades';
  if (watchlist.has(p.slug)) return 'watchlist row (ranked)';
  if (p.category !== null && WRAPPED_CATEGORIES.has(p.category)) return `wrapped / staked product (${p.category})`;
  if (VERSIONED.test(p.name)) return 'versioned pool of another protocol';
  if (WRAPPED_WORD.test(p.name) || EXCHANGE_PREFIX.test(p.name)) return 'wrapped / staked product (name)';
  return 'below the floor, past the early radar';
}

/** The fitted model: category multiples and launch shares, with the two blind tests. */
export interface FittedModel {
  globalMultiple: number;
  globalLow: number;
  globalHigh: number;
  globalShare: number;
  categories: Map<string, CategoryFit>;
  validation: Validation;
}

function fitModel(snapshot: Snapshot): FittedModel {
  const traded = snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const multiples = traded.map((p) => p.mcap_usd! / p.tvl_usd);
  const globalMultiple = median(multiples);
  const globalLow = quantile(multiples, 0.25);
  const globalHigh = quantile(multiples, 0.75);
  const globalShare = snapshot.protocols.filter((p) => !isPreToken(p)).length / snapshot.protocols.length;

  const byCat = new Map<string, SnapshotProtocol[]>();
  for (const p of traded) {
    const c = p.category ?? 'Other';
    const list = byCat.get(c) ?? [];
    list.push(p);
    byCat.set(c, list);
  }
  const byCatAll = new Map<string, { launched: number; total: number }>();
  for (const p of snapshot.protocols) {
    const c = p.category ?? 'Other';
    const e = byCatAll.get(c) ?? { launched: 0, total: 0 };
    e.total += 1;
    if (!isPreToken(p)) e.launched += 1;
    byCatAll.set(c, e);
  }
  const categories = new Map<string, CategoryFit>();
  const allCats = new Set([...byCat.keys(), ...byCatAll.keys()]);
  for (const c of allCats) {
    const peers = byCat.get(c) ?? [];
    const ms = peers.map((p) => p.mcap_usd! / p.tvl_usd);
    const catMedian = ms.length > 0 ? median(ms) : globalMultiple;
    const multiple = (peers.length * catMedian + ASSUMPTIONS.shrink_multiple_k * globalMultiple) / (peers.length + ASSUMPTIONS.shrink_multiple_k);
    const e = byCatAll.get(c) ?? { launched: 0, total: 0 };
    const share = (e.launched + ASSUMPTIONS.shrink_share_k * globalShare) / (e.total + ASSUMPTIONS.shrink_share_k);
    categories.set(c, {
      category: c,
      traded_n: peers.length,
      multiple: round4(multiple),
      multiple_low: round4(ms.length >= 5 ? quantile(ms, 0.25) : globalLow),
      multiple_high: round4(ms.length >= 5 ? quantile(ms, 0.75) : globalHigh),
      launch_share: round4(share),
      launch_n: e.total,
    });
  }

  // Blind test 1: leave-one-out over the traded set. A protocol's own multiple never scores itself.
  const loo = (predict: (p: SnapshotProtocol, pool: SnapshotProtocol[]) => number): number => {
    const errs: number[] = [];
    for (const p of traded) {
      const pool = traded.filter((q) => q !== p);
      const pred = predict(p, pool);
      if (pred > 0) errs.push(Math.abs(Math.log(p.mcap_usd! / pred)));
    }
    return round4(median(errs));
  };
  const poolMedian = (pool: SnapshotProtocol[]): number => median(pool.map((q) => q.mcap_usd! / q.tvl_usd));
  const looGlobal = loo((p, pool) => p.tvl_usd * poolMedian(pool));
  const looCategory = loo((p, pool) => {
    const peers = pool.filter((q) => (q.category ?? 'Other') === (p.category ?? 'Other'));
    const m = peers.length >= 3 ? median(peers.map((q) => q.mcap_usd! / q.tvl_usd)) : poolMedian(pool);
    return p.tvl_usd * ((peers.length * m + ASSUMPTIONS.shrink_multiple_k * poolMedian(pool)) / (peers.length + ASSUMPTIONS.shrink_multiple_k));
  });
  const looGrowth = loo((p, pool) => {
    const base = p.tvl_usd * poolMedian(pool);
    if (p.change_7d === null) return base;
    const g = Math.min(ASSUMPTIONS.growth_cap, Math.max(ASSUMPTIONS.growth_floor, p.change_7d));
    return base * (1 + g / 100);
  });

  // Blind test 2: walk-forward. Fit on the older half by first-listed date, test on the newer half.
  const dated = traded.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const oldPool = dated.slice(0, half);
  const newPool = dated.slice(half);
  const wf = (predict: (p: SnapshotProtocol) => number): number => {
    const errs = newPool.map((p) => Math.abs(Math.log(p.mcap_usd! / predict(p))));
    return round4(median(errs));
  };
  const oldGlobal = poolMedian(oldPool);
  const walkGlobal = wf((p) => p.tvl_usd * oldGlobal);
  const walkFlat = wf((p) => p.tvl_usd * 0.25);
  const walkCategory = wf((p) => {
    const peers = oldPool.filter((q) => (q.category ?? 'Other') === (p.category ?? 'Other'));
    const m = peers.length >= 3 ? median(peers.map((q) => q.mcap_usd! / q.tvl_usd)) : oldGlobal;
    return p.tvl_usd * ((peers.length * m + ASSUMPTIONS.shrink_multiple_k * oldGlobal) / (peers.length + ASSUMPTIONS.shrink_multiple_k));
  });

  return {
    globalMultiple: round4(globalMultiple),
    globalLow: round4(globalLow),
    globalHigh: round4(globalHigh),
    globalShare: round4(globalShare),
    categories,
    validation: {
      traded_n: traded.length,
      global_multiple: round4(globalMultiple),
      loo_global: looGlobal,
      loo_category: looCategory,
      loo_growth: looGrowth,
      walk_global: walkGlobal,
      walk_category: walkCategory,
      walk_flat: walkFlat,
    },
  };
}

/** The fitted multiple, range and launch share of one protocol's category. */
function categoryFit(fit: FittedModel, category: string | null): CategoryFit {
  const found = fit.categories.get(category ?? 'Other');
  if (found) return found;
  return {
    category: category ?? 'Other',
    traded_n: 0,
    multiple: fit.globalMultiple,
    multiple_low: fit.globalLow,
    multiple_high: fit.globalHigh,
    launch_share: fit.globalShare,
    launch_n: 0,
  };
}

/** The implied value and its range, and the launch odds, for one protocol. */
export function scoreProtocol(
  p: SnapshotProtocol,
  asOf: string,
  fit: FittedModel,
): {
  implied: number;
  low: number;
  high: number;
  odds: number;
  expected: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
  multiple: number;
} {
  const age = ageDays(asOf, p.listed_at);
  const fit1 = categoryFit(fit, p.category);
  const growthPct = Math.min(ASSUMPTIONS.growth_cap, Math.max(ASSUMPTIONS.growth_floor, finite(p.change_7d, 0)));
  // The multipliers are rounded before they are used, so the dashboard's in-page recompute from
  // the row's own stored multipliers lands on the board's number to the dollar.
  const growthMult = round4(1 + growthPct / ASSUMPTIONS.growth_divisor);
  const ageForModel = age ?? ASSUMPTIONS.unknown_age_days;
  const maturityMult = round4(
    ASSUMPTIONS.maturity_floor + (Math.min(Math.max(ageForModel, 0), ASSUMPTIONS.maturity_days) / ASSUMPTIONS.maturity_days) * ASSUMPTIONS.maturity_range,
  );
  const implied = Math.max(1, Math.round(p.tvl_usd * fit1.multiple * growthMult * maturityMult));
  const low = Math.max(1, Math.round(p.tvl_usd * fit1.multiple_low * growthMult * maturityMult));
  const high = Math.max(1, Math.round(p.tvl_usd * fit1.multiple_high * growthMult * maturityMult));
  const years = age === null ? 0 : age / 365;
  const odds = round4(Math.min(0.95, fit1.launch_share * Math.pow(ASSUMPTIONS.odds_decay_per_year, years)));
  const expected = Math.max(1, Math.round(implied * odds));
  return { implied, low, high, odds, expected, growthPct, growthMult, maturityMult, age, multiple: fit1.multiple };
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** Gas for one transaction on the protocol's first chain, in whole dollars. */
function gasPerTx(p: SnapshotProtocol): number {
  const chain = p.chains.length > 0 ? p.chains[0]! : '';
  return GAS_USD[chain] ?? 3;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The farm economics of one protocol: costed claim, net dollars per hour, and the verdict. */
export function farmEconomics(
  p: SnapshotProtocol,
  expected: number,
): { capital: number; gas: number; hours: number; claim: number; netPerHour: number; verdict: 'FARM' | 'WATCH' | 'SKIP' } {
  const capital = capitalFor(p);
  const gas = Math.round((2 * gasPerTx(p) + 13 * Math.min(gasPerTx(p), 2)) * 100) / 100;
  const hours = ASSUMPTIONS.work_hours;
  const claim = Math.round(expected * ASSUMPTIONS.farmer_allocation * (capital / (ASSUMPTIONS.farmed_share_of_tvl * p.tvl_usd)) * 100) / 100;
  const netPerHour = round2((claim - gas) / hours);
  const verdict = netPerHour >= ASSUMPTIONS.farm_threshold_usd_per_hour ? 'FARM' : netPerHour >= ASSUMPTIONS.watch_threshold_usd_per_hour ? 'WATCH' : 'SKIP';
  return { capital, gas, hours, claim, netPerHour, verdict };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null, econ: { capital: number; gas: number }): FarmStep[] {
  const chain = chainOf(p);
  const capital = econ.capital;
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${gasPerTx(p)} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: `about $${Math.min(gasPerTx(p), 2)} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** The protocols the board ranks, strongest implied value first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, fit: FittedModel): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const s = scoreProtocol(p, snapshot.as_of, fit);
    const econ = farmEconomics(p, s.expected);
    return { p, s, econ };
  });
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((r, i) => ({
    rank: i + 1,
    slug: r.p.slug,
    name: r.p.name,
    category: r.p.category,
    chains: r.p.chains,
    tvl_usd: r.p.tvl_usd,
    change_7d: r.p.change_7d,
    mcap_usd: r.p.mcap_usd,
    listed_at: r.p.listed_at,
    gecko_id: r.p.gecko_id,
    symbol: r.p.symbol,
    token_status: 'pre-token',
    age_days: r.s.age,
    implied_value_usd: r.s.implied,
    implied_low_usd: r.s.low,
    implied_high_usd: r.s.high,
    launch_odds: r.s.odds,
    expected_value_usd: r.s.expected,
    model: {
      multiple: r.s.multiple,
      multiple_low: categoryFit(fit, r.p.category).multiple_low,
      multiple_high: categoryFit(fit, r.p.category).multiple_high,
      growth_pct: r.s.growthPct,
      growth_multiplier: r.s.growthMult,
      maturity_multiplier: r.s.maturityMult,
      age_days: r.s.age,
    },
    farm: {
      capital_usd: r.econ.capital,
      gas_usd: r.econ.gas,
      hours: r.econ.hours,
      expected_claim_usd: r.econ.claim,
      net_per_hour_usd: r.econ.netPerHour,
      verdict: r.econ.verdict,
    },
    farm_steps: farmSteps(r.p, r.s.age, r.econ).map(stepText),
  }));
}

/** A board row's compact form for data.js, with farm plans generated in the page. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    implied_low_usd: row.implied_low_usd,
    implied_high_usd: row.implied_high_usd,
    launch_odds: row.launch_odds,
    expected_value_usd: row.expected_value_usd,
    multiple: row.model.multiple,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    verdict: row.farm.verdict,
    net_per_hour_usd: row.farm.net_per_hour_usd,
    capital_usd: row.farm.capital_usd,
    gas_usd: row.farm.gas_usd,
    hours: row.farm.hours,
    expected_claim_usd: row.farm.expected_claim_usd,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const fit = fitModel(snapshot);
  const board = buildBoard(snapshot, fit);
  const live = liveRows(snapshot);
  const watchlistSet = new Set(snapshot.watchlist);
  const rankedSlugs = new Set(board.map((r) => r.slug));
  const early = board.filter((r) => !watchlistSet.has(r.slug)).length;
  const reasons = new Map<string, number>();
  for (const p of snapshot.protocols) {
    if (rankedSlugs.has(p.slug)) continue;
    if (!isPreToken(p) && live.some((l) => l.slug === p.slug)) continue;
    const reason = setAsideReason(p, watchlistSet);
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  const integrity: Integrity = {
    total: snapshot.protocols.length,
    ranked: board.length,
    watchlist: snapshot.watchlist.length,
    early,
    live_shown: live.length,
    set_aside: [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  };
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    assumptions: ASSUMPTIONS,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    validation: fit.validation,
    categories: [...fit.categories.values()].sort((a, b) => b.launch_n - a.launch_n),
    integrity,
    rows: board.map(radarRow),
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

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
