import type { ExtractedDocument } from './ExtractedDocument.js';
import type { ParsedStatement } from './ParsedStatement.js';
import type { SourceFile } from './SourceFile.js';

/** Converte bytes em documento intermediário (PDF→texto, imagem→OCR, xlsx→planilha). */
export interface DocumentExtractor {
  readonly name: string;
  supports(file: SourceFile): boolean;
  extract(file: SourceFile): Promise<ExtractedDocument>;
}

export interface DetectionResult {
  /** 0 = não reconhece; 1 = certeza. */
  readonly confidence: number;
  readonly reason?: string;
}

/**
 * Strategy: um parser por layout de corretora/produto. Novas corretoras = nova
 * implementação registrada no ParserRegistry; nada mais muda.
 */
export interface StatementParser {
  readonly key: string; // 'xp.posicao', 'inter.rf-pj', 'generic.layout'...
  readonly version: string;
  readonly institutionName: string;
  detect(doc: ExtractedDocument): DetectionResult;
  parse(doc: ExtractedDocument): ParsedStatement;
}

export type ImportStatus = 'PENDING' | 'PARSED' | 'NEEDS_REVIEW' | 'COMMITTED' | 'FAILED';

export interface StatementImportRecord {
  readonly id: string;
  readonly userId: string;
  readonly fileName: string;
  readonly sha256: string;
  readonly status: ImportStatus;
  readonly parsed?: ParsedStatement;
}

/** Porta de persistência da trilha de importação (tabela statement_imports). */
export interface StatementImportRepository {
  get(id: string): Promise<StatementImportRecord | undefined>;
  findBySha(userId: string, sha256: string): Promise<StatementImportRecord | undefined>;
  create(input: { userId: string; file: SourceFile }): Promise<StatementImportRecord>;
  markParsed(
    id: string,
    result: { parsed: ParsedStatement; status: 'PARSED' | 'NEEDS_REVIEW' },
  ): Promise<StatementImportRecord>;
  markFailed(id: string, error: string): Promise<void>;
}
