import { DocumentExtractionService } from './DocumentExtractionService.js';
import { type ParsedStatement, ParsedStatementSchema } from './ParsedStatement.js';
import type { ParserRegistry } from './ParserRegistry.js';
import type { StatementImportRecord, StatementImportRepository } from './ports.js';
import type { SourceFile } from './SourceFile.js';
import { reconcileTotals } from './reconcile.js';

export interface ImportStatementCommand {
  readonly userId: string;
  readonly file: SourceFile;
  /** Força um parser específico (pula a detecção automática). */
  readonly parserKey?: string;
  /**
   * Relê um arquivo já importado com o parser atual (ex.: após uma correção de parser).
   * A gravação seguinte substitui a foto da conta naquela data.
   */
  readonly reprocess?: boolean;
}

export type ImportStatementResult =
  | { readonly outcome: 'DUPLICATE'; readonly record: StatementImportRecord }
  | { readonly outcome: 'PARSED' | 'NEEDS_REVIEW'; readonly record: StatementImportRecord; readonly parsed: ParsedStatement }
  | { readonly outcome: 'FAILED'; readonly record: StatementImportRecord; readonly error: string };

/**
 * Etapa 1 da ingestão: arquivo → ParsedStatement validado e persistido para revisão.
 * A etapa 2 (CommitImportUseCase: normalizar ativos, classificar e gravar posições)
 * só roda após a revisão — assim um parser com bug nunca corrompe a carteira.
 */
export class ImportStatementUseCase {
  constructor(
    private readonly extraction: DocumentExtractionService,
    private readonly parsers: ParserRegistry,
    private readonly imports: StatementImportRepository,
  ) {}

  async execute(cmd: ImportStatementCommand): Promise<ImportStatementResult> {
    const existing = await this.imports.findBySha(cmd.userId, cmd.file.sha256);
    // Falha anterior (ex.: parser ainda inexistente/corrigido depois) pode ser reprocessada.
    if (existing && existing.status !== 'FAILED' && !cmd.reprocess) return { outcome: 'DUPLICATE', record: existing };

    const record = existing ?? (await this.imports.create({ userId: cmd.userId, file: cmd.file }));
    try {
      const doc = await this.extraction.extract(cmd.file);
      const parser = this.parsers.resolve(doc, cmd.parserKey);
      const parsed = ParsedStatementSchema.parse(parser.parse(doc));

      const warnings = [...parsed.warnings, ...reconcileTotals(parsed)];
      const final: ParsedStatement = { ...parsed, warnings };
      const status = warnings.length > 0 || final.positions.length + final.transactions.length === 0
        ? 'NEEDS_REVIEW'
        : 'PARSED';

      const updated = await this.imports.markParsed(record.id, { parsed: final, status });
      return { outcome: status, record: updated, parsed: final };
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      await this.imports.markFailed(record.id, error);
      return { outcome: 'FAILED', record: { ...record, status: 'FAILED' }, error };
    }
  }
}
