import { ParserRegistry } from '../../application/ingestion/index.js';
import { BtgVisao360Parser } from './btg/BtgVisao360Parser.js';
import { DaycovalConsolidatedParser } from './daycoval/DaycovalConsolidatedParser.js';
import { ManualPositionsParser } from './manual/ManualPositionsParser.js';
import { InterConsolidatedReportParser } from './inter/InterConsolidatedReportParser.js';
import { InterFixedIncomePositionParser } from './inter/InterFixedIncomePositionParser.js';
import { XpPortfolioSpreadsheetParser } from './xp/XpPortfolioSpreadsheetParser.js';

/** Registro de todos os parsers de produção. Nova corretora = nova linha aqui. */
export function createDefaultParserRegistry(): ParserRegistry {
  return new ParserRegistry([
    new InterFixedIncomePositionParser(),
    new DaycovalConsolidatedParser(),
    new XpPortfolioSpreadsheetParser(),
    new BtgVisao360Parser(),
    new InterConsolidatedReportParser(),
    new ManualPositionsParser(),
  ]);
}
