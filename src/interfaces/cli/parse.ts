/**
 * Dry-run da ingestão: extrai, detecta o parser e mostra o que seria importado.
 * Não grava nada no banco.
 *
 *   npm run parse -- "Inter PJ.pdf" [--parser <key>] [--json]
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import {
  DocumentExtractionService, ParsedStatementSchema, reconcileTotals, toSourceFile,
} from '../../application/ingestion/index.js';
import { PdfTextExtractor } from '../../infrastructure/extraction/PdfTextExtractor.js';
import { CsvExtractor } from '../../infrastructure/extraction/CsvExtractor.js';
import { XlsxExtractor } from '../../infrastructure/extraction/XlsxExtractor.js';
import { createDefaultParserRegistry } from '../../infrastructure/parsers/index.js';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const asJson = args.includes('--json') && args.splice(args.indexOf('--json'), 1).length > 0;
const parserKey = flag('--parser');
const path = args[0];
if (!path) {
  console.error('Uso: npm run parse -- <arquivo> [--parser <key>] [--json]');
  process.exit(1);
}

const file = toSourceFile(basename(path), readFileSync(path));
let parsed;
try {
  const doc = await new DocumentExtractionService([new PdfTextExtractor(), new XlsxExtractor(), new CsvExtractor()]).extract(file);
  const parser = createDefaultParserRegistry().resolve(doc, parserKey);
  parsed = ParsedStatementSchema.parse(parser.parse(doc));
} catch (err) {
  console.error(`Falha ao processar "${file.fileName}": ${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
}
const warnings = [...parsed.warnings, ...reconcileTotals(parsed)];

if (asJson) {
  console.log(JSON.stringify({ ...parsed, warnings }, null, 2));
} else {
  console.log(`Parser:      ${parsed.parser.key}@${parsed.parser.version}`);
  console.log(`Instituição: ${parsed.institution.name}  conta ${parsed.account.ref ?? '?'}  titular ${parsed.account.holderType ?? '?'}`);
  console.log(`Posição em:  ${parsed.referenceDate ?? '?'}   total informado: ${parsed.reportedTotal ?? '?'}   caixa: ${parsed.cashBalance ?? '-'}`);
  console.table(
    parsed.positions.map((p) => ({
      ref: p.externalRef ?? '',
      nome: p.name,
      indexador: p.fixedIncome ? `${p.fixedIncome.rate ?? '?'} ${p.fixedIncome.rateType ?? ''} ${p.fixedIncome.indexer ?? ''}`.trim() : '',
      preço: p.pricing?.method ?? '',
      custo: p.costBasis,
      bruto: p.grossValue,
      'ir/iof': p.taxEstimate,
      liquido: p.netValue,
    })),
  );
  if (parsed.notes.length) console.log(`Premissas:\n - ${parsed.notes.join('\n - ')}`);
  console.log(warnings.length ? `Avisos:\n - ${warnings.join('\n - ')}` : 'Sem avisos: pronto para importar.');
}
