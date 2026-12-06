import type { HolderType } from '../../domain/portfolio/index.js';
import type { StatementImportRepository } from '../ingestion/index.js';
import { normalizeStatement } from './normalizeStatement.js';
import type { CommitSummary, PortfolioWriteRepository } from './ports.js';

export interface CommitImportCommand {
  readonly userId: string;
  readonly importId: string;
  /** Necessário para gravar importações em NEEDS_REVIEW: o usuário leu e aceitou os avisos. */
  readonly acceptWarnings?: boolean;
  readonly holderType?: HolderType;
}

export type CommitImportResult =
  | { readonly outcome: 'COMMITTED'; readonly summary: CommitSummary; readonly notes: readonly string[] }
  | { readonly outcome: 'ALREADY_COMMITTED' }
  | { readonly outcome: 'BLOCKED'; readonly warnings: readonly string[] };

/**
 * Etapa 2 da ingestão: importação revisada → carteira. Só grava o que passou na etapa 1
 * (PARSED) ou o que o usuário aceitou explicitamente (NEEDS_REVIEW + acceptWarnings).
 */
export class CommitImportUseCase {
  constructor(
    private readonly imports: StatementImportRepository,
    private readonly portfolio: PortfolioWriteRepository,
  ) {}

  async execute(cmd: CommitImportCommand): Promise<CommitImportResult> {
    const record = await this.imports.get(cmd.importId);
    if (!record || record.userId !== cmd.userId) throw new Error(`Importação ${cmd.importId} não encontrada`);
    if (record.status === 'COMMITTED') return { outcome: 'ALREADY_COMMITTED' };
    if (record.status !== 'PARSED' && record.status !== 'NEEDS_REVIEW') {
      throw new Error(`Importação ${cmd.importId} em status ${record.status} não pode ser gravada`);
    }
    if (!record.parsed) throw new Error(`Importação ${cmd.importId} sem resultado de parsing`);
    if (record.status === 'NEEDS_REVIEW' && !cmd.acceptWarnings) {
      return { outcome: 'BLOCKED', warnings: record.parsed.warnings };
    }

    const normalized = normalizeStatement(record.parsed, {
      importId: record.id,
      userId: cmd.userId,
      ...(cmd.holderType ? { holderType: cmd.holderType } : {}),
    });
    const summary = await this.portfolio.commit(normalized);
    return { outcome: 'COMMITTED', summary, notes: [...record.parsed.notes, ...normalized.notes] };
  }
}
