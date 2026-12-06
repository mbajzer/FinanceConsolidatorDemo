import { DocumentExtractionService, ImportStatementUseCase } from '../../application/ingestion/index.js';
import {
  ClassificationService, CommitImportUseCase, ConsolidatePortfolioUseCase, PendingItemsService, PublishPortfolioUseCase,
} from '../../application/portfolio/index.js';
import { RecommendationService } from '../../application/recommendation/index.js';
import { MultiDimensionalAllocator } from '../../domain/recommendation/index.js';
import { CsvExtractor } from '../../infrastructure/extraction/CsvExtractor.js';
import { PdfTextExtractor } from '../../infrastructure/extraction/PdfTextExtractor.js';
import { XlsxExtractor } from '../../infrastructure/extraction/XlsxExtractor.js';
import { CvmFundRegistry } from '../../infrastructure/market-data/CvmFundRegistry.js';
import { createDefaultParserRegistry } from '../../infrastructure/parsers/index.js';
import { type DbHandle, createDbFromEnv } from '../../infrastructure/persistence/drizzle/client.js';
import { ensureLocalUser } from '../../infrastructure/persistence/drizzle/localUser.js';
import { DrizzleGoalRepository } from '../../infrastructure/persistence/drizzle/repositories/DrizzleGoalRepository.js';
import { DrizzlePortfolioRepository } from '../../infrastructure/persistence/drizzle/repositories/DrizzlePortfolioRepository.js';
import { DrizzleReadModelRepository } from '../../infrastructure/persistence/drizzle/repositories/DrizzleReadModelRepository.js';
import { DrizzleStatementImportRepository } from '../../infrastructure/persistence/drizzle/repositories/DrizzleStatementImportRepository.js';

/** Composition root das CLIs: o único lugar que conhece todas as implementações concretas. */
export async function createContainer(handle: DbHandle = createDbFromEnv()) {
  await handle.migrate();
  const imports = new DrizzleStatementImportRepository(handle.db);
  const portfolio = new DrizzlePortfolioRepository(handle.db);
  const consolidate = new ConsolidatePortfolioUseCase(portfolio);
  const classification = new ClassificationService(portfolio);
  const pending = new PendingItemsService(consolidate, classification, portfolio, CvmFundRegistry.lazy());
  const goals = new DrizzleGoalRepository(handle.db);
  return {
    handle,
    userId: await ensureLocalUser(handle.db),
    importStatement: new ImportStatementUseCase(
      new DocumentExtractionService([new PdfTextExtractor(), new XlsxExtractor(), new CsvExtractor()]),
      createDefaultParserRegistry(),
      imports,
    ),
    commitImport: new CommitImportUseCase(imports, portfolio),
    consolidate,
    classification,
    pending,
    publish: new PublishPortfolioUseCase(consolidate, pending, new DrizzleReadModelRepository(handle.db)),
    goals,
    recommendations: new RecommendationService(consolidate, goals, new MultiDimensionalAllocator()),
  };
}
