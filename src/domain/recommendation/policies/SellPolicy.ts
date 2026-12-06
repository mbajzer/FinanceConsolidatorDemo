import type { ConsolidatedPosition } from '../../portfolio/index.js';

export type PolicyDecision = { readonly kind: 'ALLOW' } | { readonly kind: 'BLOCK'; readonly reason: string };

/**
 * Regra que impede a venda de uma posição. O motor de rebalanceamento aplica todas antes de
 * otimizar: o que é bloqueado não entra no "vendável" de nenhuma célula.
 */
export interface SellPolicy {
  readonly name: string;
  evaluate(position: ConsolidatedPosition): PolicyDecision;
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

/** Ativos travados pelo usuário (ex.: previdência, FMP-FGTS, cripto). */
export class LockedAssetPolicy implements SellPolicy {
  readonly name = 'travas do objetivo';
  private readonly patterns: readonly string[];

  constructor(
    private readonly lockedTypes: ReadonlySet<string>,
    namePatterns: readonly string[],
  ) {
    this.patterns = namePatterns.map(norm);
  }

  evaluate(p: ConsolidatedPosition): PolicyDecision {
    if (this.lockedTypes.has(p.asset.type)) return { kind: 'BLOCK', reason: `tipo ${p.asset.type} travado para venda` };
    const name = norm(p.asset.name);
    const hit = this.patterns.find((pattern) => name.includes(pattern));
    return hit ? { kind: 'BLOCK', reason: `nome contém "${hit}" (travado para venda)` } : { kind: 'ALLOW' };
  }
}

/** Não vende com prejuízo (custo conhecido acima do valor atual). */
export class NoLossPolicy implements SellPolicy {
  readonly name = 'sem venda com prejuízo';

  evaluate(p: ConsolidatedPosition): PolicyDecision {
    if (p.costBasis && p.grossValue.compare(p.costBasis) < 0) {
      const loss = p.costBasis.minus(p.grossValue).toCents().amount.toFixed(2);
      return { kind: 'BLOCK', reason: `prejuízo não realizado de R$ ${loss}` };
    }
    return { kind: 'ALLOW' };
  }
}
