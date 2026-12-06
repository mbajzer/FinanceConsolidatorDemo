import type { Cell } from '../../application/ingestion/index.js';
import type { GoalDefinition, TargetDefinition } from '../../application/recommendation/index.js';
import { ASSET_TYPES, type AssetType } from '../../domain/asset/index.js';
import { type AllocationDimension, ALLOCATION_DIMENSIONS } from '../../domain/classification/index.js';
import type { Goal } from '../../domain/goal/index.js';
import type { HolderType } from '../../domain/portfolio/index.js';
import { parseBrDecimal } from '../../infrastructure/parsers/shared/br-format.js';
import { cellText } from '../../infrastructure/parsers/shared/spreadsheet.js';

/**
 * Formato do arquivo de objetivo (uma carteira por arquivo), editável no Excel:
 *
 *   secao;dimensao;codigo;nome;atual_pct;alvo_pct;min_pct;max_pct
 *   OBJETIVO;;CARTEIRA;PF                       ← titular
 *   OBJETIVO;;NOME;Independência financeira
 *   PARAMETRO;;BANDA_PCT;Tolerância (p.p.);;5
 *   PARAMETRO;;ORDEM_MINIMA;Ordem mínima (R$);;1.000,00
 *   PARAMETRO;;VENDER_COM_PREJUIZO;S ou N;;N
 *   TRAVA;;TIPO;PENSION                         ← tipo de ativo que nunca é vendido
 *   TRAVA;;NOME;FMP                             ← trecho de nome que nunca é vendido
 *   ALVO;RF_INDEXER;POS_FIXADO;Pós-fixado;30,41;25
 *
 * Cada dimensão com ALVO preenchido precisa somar 100%. Dimensões sem nenhum alvo preenchido
 * são ignoradas (não entram no objetivo).
 */
export const GOAL_COLUMNS = ['secao', 'dimensao', 'codigo', 'nome', 'atual_pct', 'alvo_pct', 'min_pct', 'max_pct'] as const;

export interface GoalTemplateRow {
  readonly dimension: AllocationDimension;
  readonly code: string;
  readonly name: string;
  readonly currentPct: string;
  readonly targetPct?: string;
  readonly minPct?: string;
  readonly maxPct?: string;
}

export interface GoalTemplateInput {
  readonly holderType: HolderType;
  readonly name: string;
  readonly bandPct: string;
  readonly minOrderAmount: string;
  readonly allowLossSales: boolean;
  readonly lockedTypes: readonly string[];
  readonly lockedNames: readonly string[];
  readonly rows: readonly GoalTemplateRow[];
}

const br = (v: string | undefined) => (v === undefined || v === '' ? '' : v.replace('.', ','));
const cell = (v: string | undefined) => {
  const s = v ?? '';
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function renderGoalCsv(t: GoalTemplateInput): string {
  const line = (...cols: (string | undefined)[]) => cols.map(cell).join(';');
  const lines = [
    GOAL_COLUMNS.join(';'),
    line('OBJETIVO', '', 'CARTEIRA', t.holderType),
    line('OBJETIVO', '', 'NOME', t.name),
    line('PARAMETRO', '', 'BANDA_PCT', 'Tolerância antes de rebalancear (p.p.)', '', br(t.bandPct)),
    line('PARAMETRO', '', 'ORDEM_MINIMA', 'Ordem mínima (R$)', '', br(t.minOrderAmount)),
    line('PARAMETRO', '', 'VENDER_COM_PREJUIZO', 'S ou N', '', t.allowLossSales ? 'S' : 'N'),
    ...t.lockedTypes.map((v) => line('TRAVA', '', 'TIPO', v)),
    ...t.lockedNames.map((v) => line('TRAVA', '', 'NOME', v)),
    ...t.rows.map((r) => line('ALVO', r.dimension, r.code, r.name, br(r.currentPct), br(r.targetPct), br(r.minPct), br(r.maxPct))),
  ];
  return `﻿${lines.join('\r\n')}\r\n`;
}

export class GoalCsvError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Arquivo de objetivo inválido:\n  - ${problems.join('\n  - ')}`);
    this.name = 'GoalCsvError';
  }
}

/** Lê o CSV de objetivo e valida o que é de formato; a validação financeira (soma 100%) é do domínio. */
export function parseGoalCsv(rows: readonly (readonly Cell[])[]): GoalDefinition {
  const [header, ...body] = rows;
  const col = (name: string) => (header ?? []).findIndex((h) => cellText(h)?.toLowerCase() === name);
  const [cS, cD, cC, cN, , cT, cMin, cMax] = GOAL_COLUMNS.map(col) as number[];
  if ([cS, cC, cT].some((i) => (i as number) < 0)) throw new GoalCsvError([`cabeçalho esperado: ${GOAL_COLUMNS.join(';')}`]);

  const problems: string[] = [];
  let holderType: HolderType | undefined;
  let name = 'Objetivo';
  let bandPct = '5';
  let minOrderAmount = '1000';
  let allowLossSales = false;
  const lockedTypes: AssetType[] = [];
  const lockedNames: string[] = [];
  const targets: TargetDefinition[] = [];
  const pct = (raw: Cell | undefined, label: string): string | undefined => {
    const text = cellText(raw);
    if (!text) return undefined;
    const v = parseBrDecimal(text.replace('%', ''));
    if (v === undefined) problems.push(`${label}: "${text}" não é um número`);
    return v;
  };

  body.forEach((r, i) => {
    const line = i + 2;
    const section = cellText(r[cS as number])?.toUpperCase();
    const code = cellText(r[cC as number])?.toUpperCase() ?? '';
    const nameCell = cellText(r[cN as number]);
    if (!section || section.startsWith('#')) return;
    switch (section) {
      case 'OBJETIVO':
        if (code === 'CARTEIRA') {
          const h = nameCell?.toUpperCase();
          if (h === 'PF' || h === 'PJ') holderType = h;
          else problems.push(`linha ${line}: CARTEIRA deve ser PF ou PJ`);
        } else if (code === 'NOME' && nameCell) name = nameCell;
        break;
      case 'PARAMETRO': {
        const value = cellText(r[cT as number]);
        if (code === 'BANDA_PCT') bandPct = pct(r[cT as number], `linha ${line} BANDA_PCT`) ?? bandPct;
        else if (code === 'ORDEM_MINIMA') minOrderAmount = (value && parseBrDecimal(value)) || minOrderAmount;
        else if (code === 'VENDER_COM_PREJUIZO') allowLossSales = value?.toUpperCase().startsWith('S') ?? false;
        break;
      }
      case 'TRAVA':
        if (code === 'TIPO') {
          const t = nameCell?.toUpperCase() as AssetType | undefined;
          if (t && ASSET_TYPES.includes(t)) lockedTypes.push(t);
          else problems.push(`linha ${line}: tipo "${nameCell}" inválido (use ${ASSET_TYPES.join(', ')})`);
        } else if (code === 'NOME' && nameCell) lockedNames.push(nameCell);
        break;
      case 'ALVO': {
        const dimension = cellText(r[cD as number])?.toUpperCase() as AllocationDimension | undefined;
        if (!dimension || !ALLOCATION_DIMENSIONS.includes(dimension)) {
          problems.push(`linha ${line}: dimensão "${cellText(r[cD as number]) ?? ''}" inválida`);
          return;
        }
        const targetPct = pct(r[cT as number], `linha ${line} alvo`);
        if (targetPct === undefined) return; // alvo em branco: linha informativa
        const minPct = cMin !== undefined && cMin >= 0 ? pct(r[cMin], `linha ${line} min`) : undefined;
        const maxPct = cMax !== undefined && cMax >= 0 ? pct(r[cMax], `linha ${line} max`) : undefined;
        targets.push({ dimension, bucketCode: code, targetPct, ...(minPct ? { minPct } : {}), ...(maxPct ? { maxPct } : {}) });
        break;
      }
      default:
        problems.push(`linha ${line}: seção "${section}" desconhecida`);
    }
  });

  if (!holderType) problems.push('informe a carteira: OBJETIVO;;CARTEIRA;PF (ou PJ)');
  if (targets.length === 0) problems.push('nenhum alvo preenchido (coluna alvo_pct)');
  if (problems.length > 0) throw new GoalCsvError(problems);
  return {
    holderType: holderType as HolderType,
    name,
    bandPct,
    minOrderAmount,
    allowLossSales,
    locks: { assetTypes: lockedTypes, namePatterns: lockedNames },
    targets,
  };
}

/** Linhas de alvo a partir do objetivo vigente (para regenerar o arquivo com os valores salvos). */
export function targetsOf(goal: Goal | undefined): Map<string, { targetPct: string; minPct?: string; maxPct?: string }> {
  const map = new Map<string, { targetPct: string; minPct?: string; maxPct?: string }>();
  for (const t of goal?.targets.values() ?? []) {
    for (const e of t.entries) {
      map.set(`${t.dimension}:${e.bucket.code}`, {
        targetPct: e.target.points.toString(),
        ...(e.min ? { minPct: e.min.points.toString() } : {}),
        ...(e.max ? { maxPct: e.max.points.toString() } : {}),
      });
    }
  }
  return map;
}
