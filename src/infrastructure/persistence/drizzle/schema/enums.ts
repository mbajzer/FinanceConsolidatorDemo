import { pgEnum } from 'drizzle-orm/pg-core';
import { ASSET_TYPES, FI_INDEXERS, FI_RATE_TYPES } from '../../../../domain/asset/index.js';
import { ALLOCATION_DIMENSIONS } from '../../../../domain/classification/index.js';
import { HOLDER_TYPES, POSITION_SOURCES } from '../../../../domain/portfolio/index.js';
import { TRANSACTION_TYPES } from '../../../../domain/transaction/index.js';

// Os enums do banco derivam das constantes do domínio: uma única fonte de verdade.
export const holderType = pgEnum('holder_type', HOLDER_TYPES);
export const institutionKind = pgEnum('institution_kind', ['BROKER', 'BANK', 'EXCHANGE', 'INSURER']);
export const assetType = pgEnum('asset_type', ASSET_TYPES);
export const fiIndexer = pgEnum('fi_indexer', FI_INDEXERS);
export const fiRateType = pgEnum('fi_rate_type', FI_RATE_TYPES);
export const transactionType = pgEnum('transaction_type', TRANSACTION_TYPES);
export const allocationDimension = pgEnum('allocation_dim', ALLOCATION_DIMENSIONS);
export const positionSource = pgEnum('position_source', POSITION_SOURCES);
export const importStatus = pgEnum('import_status', ['PENDING', 'PARSED', 'NEEDS_REVIEW', 'COMMITTED', 'FAILED']);
export const statementKind = pgEnum('statement_kind', ['POSITION', 'TRANSACTIONS', 'MIXED']);
