/**
 * Pendências da carteira: o que falta para 100% de classificação.
 *
 *   npm run pendencias                         → lista no terminal
 *   npm run pendencias -- --gerar [arquivo]    → CSV para revisão (default data/pendencias.csv)
 *   npm run pendencias -- --aplicar [arquivo]  → aplica a coluna "decisao" e republica a carteira
 *
 * No CSV, só linhas com "decisao" preenchida são aplicadas. Sugestões de confiança ALTA/MEDIA
 * já vêm na coluna "decisao"; as de confiança BAIXA ficam só em "sugestao" (confira antes).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { toSourceFile } from '../../application/ingestion/index.js';
import type { PendingDecision, PendingKind } from '../../application/portfolio/index.js';
import { type AllocationDimension, ALLOCATION_DIMENSIONS } from '../../domain/classification/index.js';
import { CsvExtractor } from '../../infrastructure/extraction/CsvExtractor.js';
import { cellText } from '../../infrastructure/parsers/shared/spreadsheet.js';
import { createContainer } from './container.js';

const DEFAULT_FILE = 'data/pendencias.csv';
const COLUMNS = ['chave', 'ativo_id', 'ativo', 'valor_bruto', 'pendencia', 'dimensao', 'opcoes', 'sugestao', 'confianca', 'fonte', 'decisao'] as const;
const csvCell = (v: string | undefined) => {
  const s = v ?? '';
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const brNumber = (v: string) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const [mode, fileArg] = process.argv.slice(2);
const file = fileArg ?? DEFAULT_FILE;
const c = await createContainer();
try {
  if (mode === '--aplicar') {
    const doc = await new CsvExtractor().extract(toSourceFile(basename(file), readFileSync(file)));
    const [header, ...rows] = doc.sheets[0]?.rows ?? [];
    const col = (name: string) => (header ?? []).findIndex((h) => cellText(h) === name);
    const [cKey, cId, cKind, cDim, cDecision] = ['chave', 'ativo_id', 'pendencia', 'dimensao', 'decisao'].map(col) as [number, number, number, number, number];
    if ((cKey < 0 && cId < 0) || cKind < 0 || cDecision < 0) throw new Error(`Arquivo sem as colunas esperadas (${COLUMNS.join(';')})`);
    const decisions: PendingDecision[] = rows.flatMap((r) => {
      const value = cellText(r[cDecision]);
      const assetKey = cKey >= 0 ? cellText(r[cKey]) : undefined;
      const assetId = cId >= 0 ? cellText(r[cId]) : undefined;
      const kind = cellText(r[cKind]) as PendingKind | undefined;
      const dim = cellText(r[cDim])?.toUpperCase() as AllocationDimension | undefined;
      if (!value || (!assetKey && !assetId) || !kind) return [];
      return [{
        ...(assetKey ? { assetKey } : {}),
        ...(assetId ? { assetId } : {}),
        kind,
        value,
        ...(dim && ALLOCATION_DIMENSIONS.includes(dim) ? { dimension: dim } : {}),
      }];
    });
    const result = await c.pending.apply(c.userId, decisions);
    // Prazo de resgate e isenção alteram regras derivadas (ex.: estratégia "Liquidez"): recalcula o padrão.
    await c.classification.refreshDefaults();
    const published = await c.publish.execute(c.userId);
    console.log(`${result.applied} decisões aplicadas; pendências restantes: ${published.summary.pendingCount}`);
    for (const e of result.errors) console.log(`  ✗ ${e}`);
    process.exitCode = result.errors.length > 0 ? 2 : 0;
  } else {
    const items = await c.pending.list(c.userId);
    const buckets = new Map<AllocationDimension, string>();
    for (const d of ALLOCATION_DIMENSIONS) buckets.set(d, (await c.classification.buckets(c.userId, d)).map((b) => b.code).join(' | '));
    if (mode === '--gerar') {
      const lines = items.map((i) => {
        const options = i.kind === 'CLASSIFICACAO' && i.dimension ? buckets.get(i.dimension) : i.kind === 'PRAZO_RESGATE' ? 'dias até o dinheiro na conta (ex.: 30)' : 'S ou N';
        const prefill = i.confidence === 'ALTA' || i.confidence === 'MEDIA' ? i.suggestion : undefined;
        return [i.assetKey, i.assetId, i.assetLabel, brNumber(i.grossValue.amount.toString()), i.kind, i.dimension, options, i.suggestion, i.confidence, i.source, prefill]
          .map(csvCell).join(';');
      });
      // BOM: o Excel em português abre UTF-8 com acentos corretamente.
      writeFileSync(file, `﻿${[COLUMNS.join(';'), ...lines].join('\r\n')}\r\n`, 'utf8');
      const prefilled = items.filter((i) => i.confidence === 'ALTA' || i.confidence === 'MEDIA').length;
      console.log(`${items.length} pendências em ${file} (${prefilled} com decisão sugerida pré-preenchida).`);
      console.log('Revise a coluna "decisao" e aplique com: npm run pendencias -- --aplicar');
    } else {
      console.table(items.map((i) => ({
        ativo: i.assetLabel.slice(0, 45), valor: brNumber(i.grossValue.amount.toString()), pendencia: i.kind,
        dimensao: i.dimension ?? '', sugestao: i.suggestion ?? '', confianca: i.confidence ?? '',
      })));
    }
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 2;
} finally {
  await c.handle.close();
}
