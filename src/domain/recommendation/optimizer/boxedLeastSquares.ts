/**
 * Mínimos quadrados com limites por variável e soma fixa:
 *
 *   minimizar  Σ_r ω_r (a_r + Σ_j A_rj·y_j)²  +  λ Σ_j y_j²
 *   sujeito a  lb_j ≤ y_j ≤ ub_j   e   Σ_j y_j = s
 *
 * Resolvido por gradiente projetado acelerado (FISTA). A projeção no conjunto
 * {caixa ∩ hiperplano da soma} é exata: y = clip(z − τ, lb, ub), com τ por bissecção.
 *
 * Usa `number` de propósito: é um problema de otimização em unidades normalizadas (frações
 * do patrimônio, ~0–1), onde precisão de 1e-12 sobra. Valores monetários são convertidos de
 * volta para Decimal/Money (com ajuste de centavos) por quem chama.
 *
 * Com uma linha por bucket de UMA dimensão, lb = 0 e s = aporte, a solução é o
 * "water-filling" clássico; com várias dimensões, equilibra os desvios de todas.
 */
export interface BoxedLsProblem {
  /** Linhas: desvio atual a_r (peso atual − alvo) e as variáveis que afetam a linha. */
  readonly rows: readonly { readonly offset: number; readonly weight: number; readonly vars: readonly number[] }[];
  readonly lower: readonly number[];
  readonly upper: readonly number[];
  readonly sum: number;
  /** Penalidade de giro (L2): desempata em favor de movimentar menos. */
  readonly turnoverPenalty?: number;
  readonly iterations?: number;
}

export function solveBoxedLeastSquares(p: BoxedLsProblem): number[] {
  const n = p.lower.length;
  // Pequeno o bastante para não enviesar valores em centavos; só desempata soluções equivalentes.
  const lambda = p.turnoverPenalty ?? 1e-10;
  // Constante de Lipschitz do gradiente: 2·(Σ_r ω_r·|vars_r| + λ) é um limite superior seguro.
  const lipschitz = 2 * (p.rows.reduce((acc, r) => acc + r.weight * r.vars.length, 0) + lambda);
  const step = 1 / Math.max(lipschitz, 1e-12);

  const gradient = (y: readonly number[]): number[] => {
    const g = y.map((v) => 2 * lambda * v);
    for (const r of p.rows) {
      let residual = r.offset;
      for (const j of r.vars) residual += y[j] as number;
      for (const j of r.vars) g[j] = (g[j] as number) + 2 * r.weight * residual;
    }
    return g;
  };

  let y = project(new Array<number>(n).fill(p.sum / Math.max(n, 1)), p);
  let z = [...y];
  let t = 1;
  for (let k = 0; k < (p.iterations ?? 20000); k++) {
    const g = gradient(z);
    const next = project(z.map((v, j) => v - step * (g[j] as number)), p);
    // Reinício adaptativo (O'Donoghue & Candès): se o momento aponta "morro acima", zera.
    const momentumUphill = next.reduce((acc, v, j) => acc + (g[j] as number) * (v - (y[j] as number)), 0) > 0;
    const tNext = momentumUphill ? 1 : (1 + Math.sqrt(1 + 4 * t * t)) / 2;
    const moved = next.reduce((acc, v, j) => Math.max(acc, Math.abs(v - (y[j] as number))), 0);
    z = momentumUphill ? next : next.map((v, j) => v + ((t - 1) / tNext) * (v - (y[j] as number)));
    y = next;
    t = tNext;
    if (moved < 1e-15 && k > 50) break;
  }
  return y;
}

/** Projeção euclidiana em {lb ≤ y ≤ ub, Σy = s}. Exige Σlb ≤ s ≤ Σub (garantido por quem monta o problema). */
function project(z: readonly number[], p: BoxedLsProblem): number[] {
  const clipAt = (tau: number) => z.map((v, j) => Math.min(p.upper[j] as number, Math.max(p.lower[j] as number, v - tau)));
  const total = (y: number[]) => y.reduce((a, b) => a + b, 0);
  let lo = Math.min(...z.map((v, j) => v - (p.upper[j] as number))) - 1;
  let hi = Math.max(...z.map((v, j) => v - (p.lower[j] as number))) + 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (total(clipAt(mid)) > p.sum) lo = mid;
    else hi = mid;
  }
  return clipAt((lo + hi) / 2);
}
