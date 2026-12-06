import { allLines } from './ExtractedDocument.js';
import type { ExtractedDocument } from './ExtractedDocument.js';
import type { DocumentExtractor } from './ports.js';
import type { SourceFile } from './SourceFile.js';

/** Abaixo disso, consideramos o PDF como imagem escaneada (ex.: C6, Bitcoin) e tentamos OCR. */
const MIN_TEXT_CHARS = 40;

/**
 * Escolhe o extrator pelo tipo do arquivo. Se um PDF não tiver camada de texto,
 * cai para o extrator de OCR (quando configurado).
 */
export class DocumentExtractionService {
  constructor(
    private readonly extractors: readonly DocumentExtractor[],
    private readonly ocrFallback?: DocumentExtractor,
  ) {}

  async extract(file: SourceFile): Promise<ExtractedDocument> {
    const extractor = this.extractors.find((e) => e.supports(file));
    if (!extractor) throw new Error(`Formato não suportado: ${file.fileName} (${file.mimeType})`);

    const doc = await extractor.extract(file);
    if (doc.format === 'text' && allLines(doc).join('').trim().length < MIN_TEXT_CHARS) {
      if (!this.ocrFallback) {
        throw new Error(`"${file.fileName}" não tem texto extraível (provável imagem) e não há OCR configurado`);
      }
      return this.ocrFallback.extract(file);
    }
    return doc;
  }
}
