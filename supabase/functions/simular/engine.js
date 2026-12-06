// src/domain/asset/Asset.ts
var ASSET_TYPES = [
  "STOCK",
  "FII",
  "ETF",
  "BDR",
  "TREASURY",
  "FIXED_INCOME",
  "FUND",
  "PENSION",
  "CRYPTO",
  "CASH",
  "OTHER"
];

// src/domain/classification/Taxonomy.ts
var ALLOCATION_DIMENSIONS = ["ASSET_CLASS", "STRATEGY", "RF_INDEXER", "GEOGRAPHY", "LIQUIDITY", "CURRENCY"];

// src/domain/shared/decimal.ts
import { Decimal as DecimalJs } from "decimal.js";
var Decimal = DecimalJs.clone({ precision: 34, rounding: DecimalJs.ROUND_HALF_EVEN });
var dec = (value) => new Decimal(value);
var ZERO = dec(0);
var HUNDRED = dec(100);
var sum = (values) => values.reduce((acc, v) => acc.plus(v), ZERO);

// src/domain/shared/errors.ts
var DomainError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "DomainError";
  }
  code;
};

// src/domain/shared/Currency.ts
var currency = (code) => {
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new DomainError("INVALID_CURRENCY", `Moeda inv\xE1lida: "${code}"`);
  }
  return normalized;
};
var BRL = currency("BRL");
var USD = currency("USD");

// src/domain/shared/Money.ts
var Money = class _Money {
  constructor(amount, currency2) {
    this.amount = amount;
    this.currency = currency2;
  }
  amount;
  currency;
  static of(amount, currency2 = BRL) {
    return new _Money(dec(amount), currency2);
  }
  static zero(currency2 = BRL) {
    return new _Money(ZERO, currency2);
  }
  static sum(values, currency2 = BRL) {
    return values.reduce((acc, v) => acc.plus(v), _Money.zero(currency2));
  }
  plus(other) {
    this.assertSameCurrency(other);
    return new _Money(this.amount.plus(other.amount), this.currency);
  }
  minus(other) {
    this.assertSameCurrency(other);
    return new _Money(this.amount.minus(other.amount), this.currency);
  }
  times(factor) {
    return new _Money(this.amount.times(factor), this.currency);
  }
  dividedBy(divisor) {
    return new _Money(this.amount.dividedBy(divisor), this.currency);
  }
  /** this / other como fração (ex.: peso de uma posição no total). */
  ratioTo(other) {
    this.assertSameCurrency(other);
    return other.amount.isZero() ? ZERO : this.amount.dividedBy(other.amount);
  }
  /** Converte usando `rate` = unidades de `target` por 1 unidade de `this.currency`. */
  convert(target, rate) {
    return target === this.currency ? this : new _Money(this.amount.times(rate), target);
  }
  max(other) {
    this.assertSameCurrency(other);
    return this.amount.gte(other.amount) ? this : other;
  }
  min(other) {
    this.assertSameCurrency(other);
    return this.amount.lte(other.amount) ? this : other;
  }
  isZero() {
    return this.amount.isZero();
  }
  isNegative() {
    return this.amount.isNegative() && !this.amount.isZero();
  }
  isPositive() {
    return this.amount.gt(0);
  }
  compare(other) {
    this.assertSameCurrency(other);
    return this.amount.comparedTo(other.amount);
  }
  /** Arredonda para centavos (ROUND_HALF_EVEN). */
  toCents() {
    return new _Money(this.amount.toDecimalPlaces(2), this.currency);
  }
  equals(other) {
    return this.currency === other.currency && this.amount.equals(other.amount);
  }
  toString() {
    return `${this.currency} ${this.amount.toFixed(2)}`;
  }
  assertSameCurrency(other) {
    if (other.currency !== this.currency) {
      throw new DomainError(
        "CURRENCY_MISMATCH",
        `Opera\xE7\xE3o entre moedas diferentes: ${this.currency} x ${other.currency}`
      );
    }
  }
};

// src/domain/shared/Percentage.ts
var Percentage = class _Percentage {
  constructor(points) {
    this.points = points;
  }
  points;
  static of(points) {
    const value = dec(points);
    if (value.isNegative() || value.gt(HUNDRED)) {
      throw new DomainError("INVALID_PERCENTAGE", `Percentual fora de [0,100]: ${value.toString()}`);
    }
    return new _Percentage(value);
  }
  static fromFraction(fraction) {
    return _Percentage.of(dec(fraction).times(HUNDRED));
  }
  toFraction() {
    return this.points.dividedBy(HUNDRED);
  }
  toString() {
    return `${this.points.toFixed(2)}%`;
  }
};

// src/domain/goal/TargetAllocation.ts
var SUM_TOLERANCE = dec("0.01");
var TargetAllocation = class _TargetAllocation {
  constructor(dimension, entries, defaultBand) {
    this.dimension = dimension;
    this.entries = entries;
    this.defaultBand = defaultBand;
    this.byBucketId = new Map(entries.map((e) => [e.bucket.id, e]));
  }
  dimension;
  entries;
  defaultBand;
  byBucketId;
  static create(dimension, entries, defaultBand = Percentage.of(5)) {
    if (entries.length === 0) {
      throw new DomainError("EMPTY_TARGET", `Target de ${dimension} sem buckets`);
    }
    const seen = /* @__PURE__ */ new Set();
    for (const e of entries) {
      if (e.bucket.dimension !== dimension) {
        throw new DomainError(
          "DIMENSION_MISMATCH",
          `Bucket ${e.bucket.code} \xE9 de ${e.bucket.dimension}, esperado ${dimension}`
        );
      }
      if (seen.has(e.bucket.id)) {
        throw new DomainError("DUPLICATE_BUCKET", `Bucket ${e.bucket.code} repetido no target`);
      }
      seen.add(e.bucket.id);
      if (e.min && e.min.points.gt(e.target.points)) {
        throw new DomainError("INVALID_BAND", `min > target em ${e.bucket.code}`);
      }
      if (e.max && e.max.points.lt(e.target.points)) {
        throw new DomainError("INVALID_BAND", `max < target em ${e.bucket.code}`);
      }
    }
    const total = sum(entries.map((e) => e.target.points));
    if (total.minus(HUNDRED).abs().gt(SUM_TOLERANCE)) {
      throw new DomainError(
        "TARGET_SUM_NOT_100",
        `Alvos de ${dimension} somam ${total.toFixed(4)}%, esperado 100%`
      );
    }
    return new _TargetAllocation(dimension, entries, defaultBand);
  }
  entryFor(bucketId) {
    return this.byBucketId.get(bucketId);
  }
  /** Alvo em p.p.; bucket fora do target tem alvo 0 (deve ser zerado). */
  targetFor(bucketId) {
    return this.byBucketId.get(bucketId)?.target.points ?? ZERO;
  }
  bandFor(bucketId) {
    const entry = this.byBucketId.get(bucketId);
    const target = entry?.target.points ?? ZERO;
    const band = this.defaultBand.points;
    return {
      min: entry?.min?.points ?? maxOf(ZERO, target.minus(band)),
      max: entry?.max?.points ?? minOf(HUNDRED, target.plus(band))
    };
  }
};
var maxOf = (a, b) => a.gte(b) ? a : b;
var minOf = (a, b) => a.lte(b) ? a : b;

// src/domain/portfolio/Position.ts
var HOLDER_TYPES = ["PF", "PJ"];

// src/domain/portfolio/PortfolioSnapshot.ts
var positionValue = (p, basis) => basis === "GROSS" ? p.grossValue : p.netValue;

// src/domain/recommendation/model/AllocationGap.ts
function computeGapsFromValues(target, values, baseTotal) {
  const currency2 = baseTotal.currency;
  const current = new Map(values.map((v) => [v.bucket.id, v.value]));
  const buckets = /* @__PURE__ */ new Map();
  for (const e of target.entries) buckets.set(e.bucket.id, e.bucket);
  for (const v of values) buckets.set(v.bucket.id, v.bucket);
  return [...buckets.values()].map((bucket) => {
    const currentValue = current.get(bucket.id) ?? Money.zero(currency2);
    const currentPct = baseTotal.isZero() ? ZERO : currentValue.ratioTo(baseTotal).times(HUNDRED);
    const targetPct = target.targetFor(bucket.id);
    const band = target.bandFor(bucket.id);
    const targetValue = baseTotal.times(targetPct.dividedBy(HUNDRED));
    const status = currentPct.lt(band.min) ? "UNDER" : currentPct.gt(band.max) ? "OVER" : "WITHIN";
    return { bucket, currentValue, currentPct, targetPct, band, targetValue, gapValue: targetValue.minus(currentValue), status };
  });
}

// src/domain/recommendation/policies/SellPolicy.ts
var norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
var LockedAssetPolicy = class {
  constructor(lockedTypes, namePatterns) {
    this.lockedTypes = lockedTypes;
    this.patterns = namePatterns.map(norm);
  }
  lockedTypes;
  name = "travas do objetivo";
  patterns;
  evaluate(p) {
    if (this.lockedTypes.has(p.asset.type)) return { kind: "BLOCK", reason: `tipo ${p.asset.type} travado para venda` };
    const name = norm(p.asset.name);
    const hit = this.patterns.find((pattern) => name.includes(pattern));
    return hit ? { kind: "BLOCK", reason: `nome cont\xE9m "${hit}" (travado para venda)` } : { kind: "ALLOW" };
  }
};
var NoLossPolicy = class {
  name = "sem venda com preju\xEDzo";
  evaluate(p) {
    if (p.costBasis && p.grossValue.compare(p.costBasis) < 0) {
      const loss = p.costBasis.minus(p.grossValue).toCents().amount.toFixed(2);
      return { kind: "BLOCK", reason: `preju\xEDzo n\xE3o realizado de R$ ${loss}` };
    }
    return { kind: "ALLOW" };
  }
};

// src/domain/recommendation/policies/saleTax.ts
var STOCK_MONTHLY_EXEMPTION = dec(2e4);
function regressiveRate(issueDate, asOfDate) {
  if (!issueDate) return { rate: dec("0.15"), label: "al\xEDquota m\xEDnima de 15% (data de aplica\xE7\xE3o desconhecida)" };
  const days = (Date.parse(asOfDate) - Date.parse(issueDate)) / 864e5;
  if (days <= 180) return { rate: dec("0.225"), label: "22,5% (at\xE9 180 dias)" };
  if (days <= 360) return { rate: dec("0.20"), label: "20% (181 a 360 dias)" };
  if (days <= 720) return { rate: dec("0.175"), label: "17,5% (361 a 720 dias)" };
  return { rate: dec("0.15"), label: "15% (acima de 720 dias)" };
}
function estimateSaleTaxRate(p, asOfDate) {
  const a = p.asset;
  if (a.type === "CASH") return { ratio: dec(0), basis: "caixa" };
  if (a.fixedIncome?.taxExempt) return { ratio: dec(0), basis: "isento de IR" };
  if (p.netValue.compare(p.grossValue) < 0 && !p.grossValue.isZero()) {
    return { ratio: p.grossValue.minus(p.netValue).ratioTo(p.grossValue), basis: "provis\xE3o de IR/IOF do extrato" };
  }
  if (!p.costBasis) {
    return (a.type === "FIXED_INCOME" || a.type === "TREASURY" || a.type === "FUND") && p.netValue.equals(p.grossValue) ? { basis: "IR n\xE3o estim\xE1vel (extrato n\xE3o informa custo nem provis\xE3o)" } : { basis: "IR n\xE3o estim\xE1vel (custo desconhecido)" };
  }
  const gain = p.grossValue.minus(p.costBasis);
  if (!gain.isPositive()) return { ratio: dec(0), basis: "sem ganho sobre o custo" };
  const gainShare = gain.ratioTo(p.grossValue);
  switch (a.type) {
    case "STOCK":
    case "ETF":
    case "BDR":
      return { ratio: gainShare.times("0.15"), basis: "15% sobre o ganho" };
    case "FII":
      return { ratio: gainShare.times("0.20"), basis: "20% sobre o ganho" };
    case "FIXED_INCOME":
    case "TREASURY": {
      const { rate, label } = regressiveRate(a.fixedIncome?.issueDate, asOfDate);
      return { ratio: gainShare.times(rate), basis: `tabela regressiva: ${label}` };
    }
    default:
      return { ratio: gainShare.times("0.15"), basis: "15% sobre o ganho (estimativa)" };
  }
}

// src/domain/recommendation/policies/forGoal.ts
function sellPoliciesFor(goal) {
  return [
    new LockedAssetPolicy(new Set(goal.locks.assetTypes), goal.locks.namePatterns),
    ...goal.allowLossSales ? [] : [new NoLossPolicy()]
  ];
}

// src/domain/recommendation/optimizer/boxedLeastSquares.ts
function solveBoxedLeastSquares(p) {
  const n = p.lower.length;
  const lambda = p.turnoverPenalty ?? 1e-10;
  const lipschitz = 2 * (p.rows.reduce((acc, r) => acc + r.weight * r.vars.length, 0) + lambda);
  const step = 1 / Math.max(lipschitz, 1e-12);
  const gradient = (y2) => {
    const g = y2.map((v) => 2 * lambda * v);
    for (const r of p.rows) {
      let residual = r.offset;
      for (const j of r.vars) residual += y2[j];
      for (const j of r.vars) g[j] = g[j] + 2 * r.weight * residual;
    }
    return g;
  };
  let y = project(new Array(n).fill(p.sum / Math.max(n, 1)), p);
  let z = [...y];
  let t = 1;
  for (let k = 0; k < (p.iterations ?? 2e4); k++) {
    const g = gradient(z);
    const next = project(z.map((v, j) => v - step * g[j]), p);
    const momentumUphill = next.reduce((acc, v, j) => acc + g[j] * (v - y[j]), 0) > 0;
    const tNext = momentumUphill ? 1 : (1 + Math.sqrt(1 + 4 * t * t)) / 2;
    const moved = next.reduce((acc, v, j) => Math.max(acc, Math.abs(v - y[j])), 0);
    z = momentumUphill ? next : next.map((v, j) => v + (t - 1) / tNext * (v - y[j]));
    y = next;
    t = tNext;
    if (moved < 1e-15 && k > 50) break;
  }
  return y;
}
function project(z, p) {
  const clipAt = (tau) => z.map((v, j) => Math.min(p.upper[j], Math.max(p.lower[j], v - tau)));
  const total = (y) => y.reduce((a, b) => a + b, 0);
  let lo = Math.min(...z.map((v, j) => v - p.upper[j])) - 1;
  let hi = Math.max(...z.map((v, j) => v - p.lower[j])) + 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (total(clipAt(mid)) > p.sum) lo = mid;
    else hi = mid;
  }
  return clipAt((lo + hi) / 2);
}

// src/domain/recommendation/engines/MultiDimensionalAllocator.ts
var DUST = 1;
var UNKNOWN_TAX_RATIO = dec("0.075");
var LISTED_TYPES = /* @__PURE__ */ new Set(["STOCK", "FII", "ETF", "BDR"]);
var MultiDimensionalAllocator = class {
  allocate(input) {
    if (!input.contribution.isPositive()) throw new DomainError("INVALID_CONTRIBUTION", "O aporte deve ser positivo");
    const ctx = buildContext(input);
    const after = ctx.total.plus(input.contribution);
    const s = input.contribution.ratioTo(after).toNumber();
    const amounts = ctx.cells.length === 0 ? [] : this.solve(ctx, after, ctx.cells.map(() => 0), ctx.cells.map(() => s), s, input.contribution);
    const orders = [];
    ctx.cells.forEach((cell, i) => {
      const amount = amounts[i];
      if (amount?.isPositive()) orders.push(buyOrder(ctx, cell, amount));
    });
    if (ctx.cells.length === 0) ctx.warnings.push("Nenhuma posi\xE7\xE3o classificada nas dimens\xF5es com alvo: aporte n\xE3o distribu\xEDdo");
    const allocated = Money.sum(orders.map((o) => o.amount), after.currency);
    return {
      dimensions: ctx.dims,
      asOfDate: input.portfolio.asOfDate,
      total: after,
      contribution: input.contribution,
      unallocated: input.contribution.minus(allocated),
      gapsBefore: gaps(ctx, ctx.total, /* @__PURE__ */ new Map()),
      gapsAfter: gaps(ctx, after, cellDeltas(ctx, amounts)),
      orders: orders.sort((a, b) => b.amount.compare(a.amount)),
      blocked: [],
      warnings: ctx.warnings
    };
  }
  propose(input) {
    const ctx = buildContext(input);
    const zero = Money.zero(ctx.total.currency);
    const gapsBefore = gaps(ctx, ctx.total, /* @__PURE__ */ new Map());
    const blocked = /* @__PURE__ */ new Map();
    for (const p of input.portfolio.positions) {
      for (const policy of input.sellPolicies) {
        const decision = policy.evaluate(p);
        if (decision.kind === "BLOCK") {
          blocked.set(p.asset.id, { assetId: p.asset.id, name: p.asset.ticker ?? p.asset.name, value: ctx.value(p), reason: decision.reason });
          break;
        }
      }
    }
    const outOfBand = Object.values(gapsBefore).some((list) => list?.some((g) => g.status !== "WITHIN"));
    const base = {
      dimensions: ctx.dims,
      asOfDate: input.portfolio.asOfDate,
      total: ctx.total,
      mode: input.mode,
      gapsBefore,
      blocked: [...blocked.values()],
      warnings: ctx.warnings
    };
    if (input.mode === "BAND_ONLY" && !outOfBand) {
      return { ...base, withinBands: true, gapsAfter: gapsBefore, orders: [], netCashFlow: zero, estimatedTax: zero };
    }
    const overBuckets = new Set(
      Object.values(gapsBefore).flatMap((list) => (list ?? []).filter((g) => g.gapValue.isNegative()).map((g) => g.bucket.id))
    );
    const sellable = ctx.cells.map((c) => Money.sum(c.positions.filter((p) => !blocked.has(p.asset.id)).map(ctx.value), zero.currency));
    const totalSellable = Money.sum(sellable, zero.currency);
    const T = ctx.total;
    const lower = ctx.cells.map((c, i) => {
      const canSell = input.mode === "FULL" || Object.values(c.ref.buckets).some((b) => b && overBuckets.has(b.id));
      return canSell && !c.ref.virtual ? -sellable[i].ratioTo(T).toNumber() : 0;
    });
    const upper = ctx.cells.map(() => totalSellable.ratioTo(T).toNumber());
    const amounts = this.solve(ctx, T, lower, upper, 0, zero);
    const raw = [];
    ctx.cells.forEach((cell, i) => {
      const amount = amounts[i];
      if (amount.isPositive()) raw.push(buyOrder(ctx, cell, amount));
      else if (amount.isNegative()) raw.push(sellOrder(ctx, cell, amount.times(-1), blocked, input.portfolio.asOfDate));
    });
    const stockIds = new Set(input.portfolio.positions.filter((p) => p.asset.type === "STOCK").map((p) => p.asset.id));
    const orders = applyStockExemption(raw, stockIds);
    const sells = orders.filter((o) => o.side === "SELL");
    const buys = orders.filter((o) => o.side === "BUY");
    const estimatedTax = Money.sum(sells.flatMap((o) => o.sells ?? []).map((s) => s.estimatedTax ?? zero), zero.currency);
    return {
      ...base,
      withinBands: !outOfBand,
      gapsAfter: gaps(ctx, T, cellDeltas(ctx, amounts)),
      orders: [...sells.sort((a, b) => b.amount.compare(a.amount)), ...buys.sort((a, b) => b.amount.compare(a.amount))],
      netCashFlow: Money.sum(sells.map((o) => o.amount), zero.currency).minus(Money.sum(buys.map((o) => o.amount), zero.currency)),
      estimatedTax
    };
  }
  /**
   * Otimiza (em frações do patrimônio de referência `T`) e converte para Money em centavos,
   * descartando ordens abaixo do mínimo e fechando a soma exata em `target`.
   */
  solve(ctx, T, lower0, upper0, s, target) {
    const rows = buildRows(ctx, T);
    const lower = [...lower0];
    const upper = [...upper0];
    const min = ctx.input.constraints.minOrderAmount;
    let y = [];
    for (let round = 0; round <= ctx.cells.length; round++) {
      y = solveBoxedLeastSquares({ rows, lower, upper, sum: s });
      const small = y.map((v, i2) => ({ i: i2, abs: Math.abs(v) * T.amount.toNumber() })).filter(({ i: i2, abs }) => abs > 0 && abs < Math.max(min.amount.toNumber(), DUST) && !(lower[i2] === 0 && upper[i2] === 0));
      if (small.length === 0) break;
      const { i } = small.reduce((a, b) => b.abs < a.abs ? b : a);
      const [lo, up] = [lower[i], upper[i]];
      lower[i] = 0;
      upper[i] = 0;
      const feasible = sumOf(lower) <= s + 1e-12 && s - 1e-12 <= sumOf(upper);
      if (!feasible) {
        lower[i] = lo;
        upper[i] = up;
        break;
      }
    }
    const amounts = y.map((v) => {
      const m = T.times(dec(v.toFixed(12))).toCents();
      return m.amount.abs().lt(DUST) ? Money.zero(T.currency) : m;
    });
    const residual = target.minus(Money.sum(amounts, T.currency));
    if (!residual.isZero() && amounts.length > 0) {
      const largest = amounts.reduce((best, a, i) => a.amount.abs().gt(amounts[best].amount.abs()) ? i : best, 0);
      amounts[largest] = amounts[largest].plus(residual);
    }
    return amounts;
  }
};
function buildContext(input) {
  if (input.targets.length === 0) throw new DomainError("NO_TARGETS", "Defina ao menos um alvo de aloca\xE7\xE3o");
  const dims = input.targets.map((t) => t.dimension);
  if (new Set(dims).size !== dims.length) throw new DomainError("DUPLICATE_DIMENSION", "Um alvo por dimens\xE3o");
  const basis = input.constraints.valuationBasis;
  const value = (p) => positionValue(p, basis);
  const currency2 = input.portfolio.baseCurrency;
  const total = Money.sum(input.portfolio.positions.map(value), currency2);
  const warnings = [];
  const bucketValues = /* @__PURE__ */ new Map();
  for (const d of dims) {
    const byBucket = /* @__PURE__ */ new Map();
    for (const p of input.portfolio.positions) {
      const b = p.buckets[d];
      if (!b) continue;
      const current = byBucket.get(b.id);
      byBucket.set(b.id, { bucket: b, value: (current?.value ?? Money.zero(currency2)).plus(value(p)) });
    }
    bucketValues.set(d, byBucket);
  }
  const groups = /* @__PURE__ */ new Map();
  const unassigned = [];
  for (const p of input.portfolio.positions) {
    const bs = dims.map((d) => p.buckets[d]);
    if (bs.some((b) => !b)) {
      unassigned.push(p);
      continue;
    }
    const key = bs.map((b) => b.id).join("|");
    const group = groups.get(key) ?? { buckets: Object.fromEntries(dims.map((d, i) => [d, bs[i]])), positions: [] };
    group.positions.push(p);
    groups.set(key, group);
  }
  const cells = [...groups.entries()].map(([key, g]) => ({
    ref: { key, label: dims.map((d) => g.buckets[d]?.name).join(" \xB7 "), buckets: g.buckets, virtual: false },
    positions: g.positions,
    value: Money.sum(g.positions.map(value), currency2)
  }));
  for (const t of input.targets) {
    for (const e of t.entries) {
      if (e.target.points.isZero() || cells.some((c) => c.ref.buckets[t.dimension]?.id === e.bucket.id)) continue;
      cells.push({
        ref: { key: `virtual:${t.dimension}:${e.bucket.code}`, label: e.bucket.name, buckets: { [t.dimension]: e.bucket }, virtual: true },
        positions: [],
        value: Money.zero(currency2)
      });
    }
  }
  if (unassigned.length > 0) {
    const v = Money.sum(unassigned.map(value), currency2);
    const names = unassigned.slice(0, 6).map((p) => p.asset.ticker ?? p.asset.name).join(", ");
    warnings.push(`${unassigned.length} ativo(s) sem classifica\xE7\xE3o em ${dims.join("/")} ficam fora do c\xE1lculo (R$ ${v.toCents().amount.toFixed(2)}): ${names}`);
  }
  return { input, dims, cells, bucketValues, total, value, warnings };
}
function buildRows(ctx, T) {
  const rows = [];
  for (const target of ctx.input.targets) {
    const d = target.dimension;
    const values = ctx.bucketValues.get(d);
    const bucketIds = /* @__PURE__ */ new Set([...target.entries.map((e) => e.bucket.id), ...values.keys()]);
    for (const id of bucketIds) {
      const current = values.get(id)?.value ?? Money.zero(T.currency);
      const offset = current.ratioTo(T).minus(target.targetFor(id).dividedBy(HUNDRED)).toNumber();
      const vars = ctx.cells.flatMap((c, i) => c.ref.buckets[d]?.id === id ? [i] : []);
      rows.push({ offset, weight: 1, vars });
    }
  }
  return rows;
}
function cellDeltas(ctx, amounts) {
  const deltas = /* @__PURE__ */ new Map();
  ctx.cells.forEach((c, i) => {
    const a = amounts[i];
    if (!a) return;
    for (const b of Object.values(c.ref.buckets)) if (b) deltas.set(b.id, (deltas.get(b.id) ?? Money.zero(a.currency)).plus(a));
  });
  return deltas;
}
function gaps(ctx, total, deltas) {
  return Object.fromEntries(
    ctx.input.targets.map((t) => {
      const values = [...(ctx.bucketValues.get(t.dimension) ?? /* @__PURE__ */ new Map()).values()].map((v) => ({
        bucket: v.bucket,
        value: v.value.plus(deltas.get(v.bucket.id) ?? Money.zero(total.currency))
      }));
      for (const e of t.entries) {
        const delta = deltas.get(e.bucket.id);
        if (delta && !values.some((v) => v.bucket.id === e.bucket.id)) values.push({ bucket: e.bucket, value: delta });
      }
      return [t.dimension, computeGapsFromValues(t, values, total)];
    })
  );
}
var pct = (d) => `${d.toFixed(1).replace(".", ",")}%`;
function rationale(ctx, cell) {
  const total = ctx.total;
  return ctx.input.targets.map((t) => {
    const b = cell.ref.buckets[t.dimension];
    if (!b) return void 0;
    const current = ctx.bucketValues.get(t.dimension)?.get(b.id)?.value ?? Money.zero(total.currency);
    return `${b.name}: ${pct(current.ratioTo(total).times(HUNDRED))} \u2192 alvo ${pct(t.targetFor(b.id))}`;
  }).filter(Boolean).join(" | ");
}
function liquidityDays(p) {
  if (p.asset.type === "CASH") return 0;
  if (p.asset.liquidityDays !== void 0) return p.asset.liquidityDays;
  if (LISTED_TYPES.has(p.asset.type) || /^[A-Z]{4}\d{1,2}$/.test(p.asset.ticker ?? "")) return 2;
  return void 0;
}
function buyOrder(ctx, cell, amount) {
  const buyCandidates = [...cell.positions].sort((a, b) => ctx.value(b).compare(ctx.value(a))).slice(0, 5).map((p) => {
    const days = liquidityDays(p);
    return { assetId: p.asset.id, name: p.asset.ticker ?? p.asset.name, currentValue: ctx.value(p), ...days !== void 0 ? { liquidityDays: days } : {} };
  });
  if (cell.ref.virtual) ctx.warnings.push(`Sem ativo na carteira em "${cell.ref.label}": escolha um ativo para a compra`);
  return { side: "BUY", cell: cell.ref, amount, rationale: rationale(ctx, cell), buyCandidates };
}
function sellOrder(ctx, cell, amount, blocked, asOfDate) {
  const candidates = cell.positions.filter((p) => !blocked.has(p.asset.id)).map((p) => ({ p, tax: estimateSaleTaxRate(p, asOfDate), days: liquidityDays(p) })).sort((a, b) => (a.tax.ratio ?? UNKNOWN_TAX_RATIO).comparedTo(b.tax.ratio ?? UNKNOWN_TAX_RATIO) || (a.days ?? 9999) - (b.days ?? 9999) || ctx.value(b.p).compare(ctx.value(a.p)));
  const sells = [];
  let remaining = amount;
  for (const { p, tax, days } of candidates) {
    if (!remaining.isPositive()) break;
    const take = remaining.min(ctx.value(p)).toCents();
    if (!take.isPositive()) continue;
    const notes = [];
    if (days === void 0) {
      notes.push(p.asset.fixedIncome?.maturityDate ? `sem liquidez di\xE1ria: venda antecipada a mercado (vence em ${p.asset.fixedIncome.maturityDate})` : "prazo de resgate desconhecido");
    } else if (days > 30) notes.push(`resgate em D+${days}`);
    if (take.equals(ctx.value(p).toCents())) notes.push("venda total da posi\xE7\xE3o");
    sells.push({
      assetId: p.asset.id,
      name: p.asset.ticker ?? p.asset.name,
      amount: take,
      ...tax.ratio !== void 0 ? { estimatedTax: take.times(tax.ratio).toCents() } : {},
      taxBasis: tax.basis,
      notes
    });
    remaining = remaining.minus(take);
  }
  return { side: "SELL", cell: cell.ref, amount, rationale: rationale(ctx, cell), sells };
}
function applyStockExemption(orders, stockIds) {
  const stockSales = orders.flatMap((o) => o.sells ?? []).filter((s) => stockIds.has(s.assetId));
  const total = Money.sum(stockSales.map((s) => s.amount));
  if (stockSales.length === 0 || total.amount.gt(STOCK_MONTHLY_EXEMPTION)) return [...orders];
  return orders.map((o) => !o.sells ? o : {
    ...o,
    sells: o.sells.map((s) => !stockIds.has(s.assetId) ? s : {
      ...s,
      estimatedTax: Money.zero(s.amount.currency),
      taxBasis: "isento: vendas de a\xE7\xF5es \u2264 R$ 20 mil no m\xEAs (se n\xE3o houver outras vendas no m\xEAs)"
    })
  });
}
var sumOf = (xs) => xs.reduce((a, b) => a + b, 0);

// src/interfaces/edge/simulate.ts
var SimulationError = class extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "SimulationError";
  }
  code;
};
var engine = new MultiDimensionalAllocator();
function simulate(input, request) {
  const holderType = String(request.holderType ?? "").toUpperCase();
  if (!HOLDER_TYPES.includes(holderType)) throw new SimulationError("INVALID_REQUEST", "holderType deve ser PF ou PJ");
  if (request.kind !== "CONTRIBUTION" && request.kind !== "REBALANCE") throw new SimulationError("INVALID_REQUEST", "kind deve ser CONTRIBUTION ou REBALANCE");
  const basis = request.basis === "NET" ? "NET" : "GROSS";
  if (!input.goal || input.targets.length === 0) {
    throw new SimulationError("GOAL_NOT_DEFINED", `A carteira ${holderType} n\xE3o tem objetivo definido. Defina os alvos na tela de Objetivos.`);
  }
  const holdings = input.holdings.filter((h) => h.holder_type === holderType);
  if (holdings.length === 0) throw new SimulationError("EMPTY_PORTFOLIO", `A carteira ${holderType} n\xE3o tem posi\xE7\xF5es importadas.`);
  const goal = input.goal;
  const band = Percentage.of(goal.rebalance_band_pct);
  const targets = buildTargets(input.targets, band);
  const portfolio = buildSnapshot(holdings);
  const constraints = { minOrderAmount: Money.of(goal.min_order_amount), valuationBasis: basis };
  const base = { holderType, goalName: goal.name, asOfDate: portfolio.asOfDate, basis };
  if (request.kind === "CONTRIBUTION") {
    const amount = parseAmount(request.amount);
    const plan2 = engine.allocate({ portfolio, targets, constraints, contribution: Money.of(amount) });
    return {
      kind: "CONTRIBUTION",
      ...base,
      ...common(plan2),
      contribution: cents(plan2.contribution),
      unallocated: cents(plan2.unallocated)
    };
  }
  const mode = request.mode === "FULL" ? "FULL" : "BAND_ONLY";
  const plan = engine.propose({
    portfolio,
    targets,
    constraints,
    mode,
    sellPolicies: sellPoliciesFor({
      locks: {
        assetTypes: (goal.constraints.lockedAssetTypes ?? []).filter((t) => ASSET_TYPES.includes(t)),
        namePatterns: goal.constraints.lockedNamePatterns ?? []
      },
      allowLossSales: goal.constraints.allowLossSales ?? false
    })
  });
  const sold = Money.sum(plan.orders.filter((o) => o.side === "SELL").map((o) => o.amount));
  return {
    kind: "REBALANCE",
    ...base,
    ...common(plan),
    mode,
    withinBands: plan.withinBands,
    totalSold: cents(sold),
    netCashFlow: cents(plan.netCashFlow),
    estimatedTax: cents(plan.estimatedTax)
  };
}
function common(plan) {
  return {
    total: cents(plan.total),
    totalBought: cents(Money.sum(plan.orders.filter((o) => o.side === "BUY").map((o) => o.amount))),
    orders: plan.orders.map(toOrderJson),
    allocation: Object.entries(plan.gapsBefore).map(([dimension, before]) => {
      const after = new Map((plan.gapsAfter[dimension] ?? []).map((g) => [g.bucket.id, g]));
      return {
        dimension,
        buckets: before.map((g) => {
          const a = after.get(g.bucket.id) ?? g;
          return {
            code: g.bucket.code,
            name: g.bucket.name,
            currentValue: cents(g.currentValue),
            afterValue: cents(a.currentValue),
            currentPct: pct2(g.currentPct),
            afterPct: pct2(a.currentPct),
            targetPct: pct2(g.targetPct),
            bandMin: pct2(g.band.min),
            bandMax: pct2(g.band.max),
            status: g.status
          };
        })
      };
    }),
    blocked: plan.blocked.map((b) => ({ assetId: b.assetId, name: b.name, value: cents(b.value), reason: b.reason })),
    warnings: plan.warnings
  };
}
function toOrderJson(o) {
  return {
    side: o.side,
    amount: cents(o.amount),
    label: o.cell.label,
    virtual: o.cell.virtual,
    buckets: Object.fromEntries(Object.entries(o.cell.buckets).map(([d, b]) => [d, { code: b.code, name: b.name }])),
    rationale: o.rationale,
    buyCandidates: (o.buyCandidates ?? []).map((c) => ({
      assetId: c.assetId,
      name: c.name,
      currentValue: cents(c.currentValue),
      liquidityDays: c.liquidityDays ?? null
    })),
    sells: (o.sells ?? []).map((s) => ({
      assetId: s.assetId,
      name: s.name,
      amount: cents(s.amount),
      estimatedTax: s.estimatedTax ? cents(s.estimatedTax) : null,
      taxBasis: s.taxBasis,
      notes: s.notes
    }))
  };
}
function buildTargets(rows, band) {
  const byDim = /* @__PURE__ */ new Map();
  for (const r of rows) {
    const dimension = r.dimension;
    if (!ALLOCATION_DIMENSIONS.includes(dimension)) throw new SimulationError("INVALID_GOAL", `Dimens\xE3o desconhecida no objetivo: ${r.dimension}`);
    const list = byDim.get(dimension) ?? [];
    list.push({
      bucket: { id: r.bucket_id, dimension, code: r.bucket_code, name: r.bucket_name },
      target: Percentage.of(r.target_pct),
      ...r.min_pct !== null ? { min: Percentage.of(r.min_pct) } : {},
      ...r.max_pct !== null ? { max: Percentage.of(r.max_pct) } : {}
    });
    byDim.set(dimension, list);
  }
  try {
    return [...byDim.entries()].map(([d, entries]) => TargetAllocation.create(d, entries, band));
  } catch (err) {
    throw new SimulationError("INVALID_GOAL", err instanceof Error ? err.message : String(err));
  }
}
function buildSnapshot(holdings) {
  const positions = holdings.map((h) => {
    const type = h.asset_type;
    const hasFixedIncome = type === "FIXED_INCOME" || type === "TREASURY" || h.maturity_date !== null || h.issue_date !== null || h.tax_exempt !== null;
    const asset = {
      id: h.asset_id,
      type,
      name: h.name,
      currency: BRL,
      ...h.ticker ? { ticker: h.ticker } : {},
      ...h.liquidity_days !== null ? { liquidityDays: h.liquidity_days } : {},
      ...hasFixedIncome ? {
        fixedIncome: {
          fgcCovered: false,
          ...h.issue_date ? { issueDate: h.issue_date } : {},
          ...h.maturity_date ? { maturityDate: h.maturity_date } : {},
          ...h.tax_exempt !== null ? { taxExempt: h.tax_exempt } : {}
        }
      } : {}
    };
    const buckets = Object.fromEntries(
      Object.entries(h.buckets ?? {}).filter(([d, b]) => b && ALLOCATION_DIMENSIONS.includes(d)).map(([d, b]) => [d, { id: b.id, code: b.code, name: b.name, dimension: d }])
    );
    return {
      asset,
      buckets,
      holderTypes: [h.holder_type],
      accountIds: [],
      ...h.quantity !== null ? { quantity: dec(h.quantity) } : {},
      ...h.cost_basis !== null ? { costBasis: Money.of(h.cost_basis) } : {},
      grossValue: Money.of(h.gross_value),
      netValue: Money.of(h.net_value)
    };
  });
  const asOfDate = holdings.reduce((max, h) => h.as_of_date > max ? h.as_of_date : max, "0000-00-00");
  const cash = Money.sum(positions.filter((p) => p.asset.type === "CASH").map((p) => p.grossValue));
  return { userId: "", asOfDate, baseCurrency: BRL, positions, cash };
}
function parseAmount(raw) {
  if (raw === void 0 || raw === null || raw === "") throw new SimulationError("INVALID_REQUEST", "Informe o valor do aporte (amount)");
  const text = String(raw).trim();
  const normalized = /,/.test(text) ? text.replace(/\./g, "").replace(",", ".") : text;
  if (!/^\d+(\.\d+)?$/.test(normalized) || Number(normalized) <= 0) {
    throw new SimulationError("INVALID_REQUEST", `Valor de aporte inv\xE1lido: "${text}"`);
  }
  return normalized;
}
var cents = (m) => m.toCents().amount.toFixed(2);
var pct2 = (d) => d.toDecimalPlaces(4).toString();
export {
  SimulationError,
  simulate
};
