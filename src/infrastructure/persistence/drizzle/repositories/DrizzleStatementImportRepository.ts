import { and, eq } from 'drizzle-orm';
import {
  type ParsedStatement, ParsedStatementSchema, type SourceFile, type StatementImportRecord,
  type StatementImportRepository,
} from '../../../../application/ingestion/index.js';
import type { Db } from '../client.js';
import { statementImports } from '../schema/index.js';

type Row = typeof statementImports.$inferSelect;

export class DrizzleStatementImportRepository implements StatementImportRepository {
  constructor(private readonly db: Db) {}

  async get(id: string): Promise<StatementImportRecord | undefined> {
    const [row] = await this.db.select().from(statementImports).where(eq(statementImports.id, id));
    return row && toRecord(row);
  }

  async findBySha(userId: string, sha256: string): Promise<StatementImportRecord | undefined> {
    const [row] = await this.db
      .select()
      .from(statementImports)
      .where(and(eq(statementImports.userId, userId), eq(statementImports.fileSha256, sha256)));
    return row && toRecord(row);
  }

  async create({ userId, file }: { userId: string; file: SourceFile }): Promise<StatementImportRecord> {
    const [row] = await this.db
      .insert(statementImports)
      .values({ userId, fileName: file.fileName, fileSha256: file.sha256 })
      .returning();
    return toRecord(row as Row);
  }

  async markParsed(id: string, result: { parsed: ParsedStatement; status: 'PARSED' | 'NEEDS_REVIEW' }): Promise<StatementImportRecord> {
    const { parsed } = result;
    const [row] = await this.db
      .update(statementImports)
      .set({
        status: result.status,
        parserKey: parsed.parser.key,
        parserVersion: parsed.parser.version,
        statementKind: parsed.kind,
        referenceDate: parsed.referenceDate ?? null,
        rawExtraction: parsed,
        warnings: parsed.warnings,
        error: null,
      })
      .where(eq(statementImports.id, id))
      .returning();
    return toRecord(row as Row);
  }

  async markFailed(id: string, error: string): Promise<void> {
    await this.db.update(statementImports).set({ status: 'FAILED', error }).where(eq(statementImports.id, id));
  }
}

function toRecord(row: Row): StatementImportRecord {
  return {
    id: row.id,
    userId: row.userId,
    fileName: row.fileName,
    sha256: row.fileSha256,
    status: row.status,
    // Revalida o JSON gravado: protege contra registros de versões antigas do contrato.
    ...(row.rawExtraction ? { parsed: ParsedStatementSchema.parse(row.rawExtraction) } : {}),
  };
}
