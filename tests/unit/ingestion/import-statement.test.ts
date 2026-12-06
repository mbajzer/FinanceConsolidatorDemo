import { describe, expect, it } from 'vitest';
import {
  DocumentExtractionService, type DocumentExtractor, type ExtractedDocument, ImportStatementUseCase,
  type ParsedStatement, ParserRegistry, type StatementImportRecord, type StatementImportRepository,
  toSourceFile,
} from '../../../src/application/ingestion/index.js';
import { GenericLayoutParser } from '../../../src/infrastructure/parsers/generic/GenericLayoutParser.js';
import { exampleLayout, exampleStatement } from '../../fixtures/example-broker.js';

class InMemoryImports implements StatementImportRepository {
  readonly rows = new Map<string, StatementImportRecord & { error?: string }>();

  async get(id: string) {
    return this.rows.get(id);
  }
  async findBySha(userId: string, sha256: string) {
    return [...this.rows.values()].find((r) => r.userId === userId && r.sha256 === sha256);
  }
  async create({ userId, file }: { userId: string; file: { fileName: string; sha256: string } }) {
    const record: StatementImportRecord = {
      id: `imp-${this.rows.size + 1}`, userId, fileName: file.fileName, sha256: file.sha256, status: 'PENDING',
    };
    this.rows.set(record.id, record);
    return record;
  }
  async markParsed(id: string, result: { parsed: ParsedStatement; status: 'PARSED' | 'NEEDS_REVIEW' }) {
    const updated = { ...this.rows.get(id)!, status: result.status, parsed: result.parsed };
    this.rows.set(id, updated);
    return updated;
  }
  async markFailed(id: string, error: string) {
    this.rows.set(id, { ...this.rows.get(id)!, status: 'FAILED', error });
  }
}

const fakeExtractor = (doc: ExtractedDocument): DocumentExtractor => ({
  name: 'fake',
  supports: () => true,
  extract: async () => doc,
});

function setup(doc: ExtractedDocument, ocr?: DocumentExtractor) {
  const imports = new InMemoryImports();
  const useCase = new ImportStatementUseCase(
    new DocumentExtractionService([fakeExtractor(doc)], ocr),
    new ParserRegistry([new GenericLayoutParser(exampleLayout)]),
    imports,
  );
  return { imports, useCase };
}

const file = (content = 'a') => toSourceFile('extrato.pdf', new TextEncoder().encode(content));

describe('ImportStatementUseCase', () => {
  it('importa e marca PARSED quando reconcilia com o total do extrato', async () => {
    const { useCase } = setup(exampleStatement());
    const result = await useCase.execute({ userId: 'u1', file: file() });
    expect(result.outcome).toBe('PARSED');
    if (result.outcome === 'PARSED') expect(result.parsed.positions).toHaveLength(5);
  });

  it('é idempotente pelo hash do arquivo', async () => {
    const { useCase } = setup(exampleStatement());
    await useCase.execute({ userId: 'u1', file: file() });
    const again = await useCase.execute({ userId: 'u1', file: file() });
    expect(again.outcome).toBe('DUPLICATE');
  });

  it('envia para revisão quando a soma não bate com o total informado', async () => {
    const { useCase } = setup(exampleStatement({ total: '70.000,00' }));
    const result = await useCase.execute({ userId: 'u1', file: file() });
    expect(result.outcome).toBe('NEEDS_REVIEW');
    if (result.outcome === 'NEEDS_REVIEW') expect(result.parsed.warnings[0]).toMatch(/difere do total/);
  });

  it('PDF sem texto cai no OCR; sem OCR, registra FAILED com motivo claro', async () => {
    const scanned: ExtractedDocument = { format: 'text', origin: 'pdf', pages: [{ number: 1, lines: [] }] };

    const withoutOcr = setup(scanned);
    const failed = await withoutOcr.useCase.execute({ userId: 'u1', file: file('scan') });
    expect(failed.outcome).toBe('FAILED');
    expect(withoutOcr.imports.rows.get(failed.record.id)?.error).toMatch(/OCR/);

    const withOcr = setup(scanned, fakeExtractor(exampleStatement()));
    const ok = await withOcr.useCase.execute({ userId: 'u1', file: file('scan') });
    expect(ok.outcome).toBe('PARSED');
  });
});
