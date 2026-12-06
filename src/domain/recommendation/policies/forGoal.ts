import type { Goal } from '../../goal/index.js';
import { LockedAssetPolicy, NoLossPolicy, type SellPolicy } from './SellPolicy.js';

/** Políticas de venda de um objetivo: travas do usuário + (salvo permissão) sem venda com prejuízo. */
export function sellPoliciesFor(goal: Pick<Goal, 'locks' | 'allowLossSales'>): SellPolicy[] {
  return [
    new LockedAssetPolicy(new Set(goal.locks.assetTypes), goal.locks.namePatterns),
    ...(goal.allowLossSales ? [] : [new NoLossPolicy()]),
  ];
}
