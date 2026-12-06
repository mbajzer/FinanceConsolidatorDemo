import type { ExtractedDocument } from './ExtractedDocument.js';
import type { StatementParser } from './ports.js';

export class ParserNotFoundError extends Error {
  constructor(readonly candidates: readonly { key: string; confidence: number }[]) {
    super(
      `Nenhum parser reconheceu o documento (melhores: ${
        candidates.map((c) => `${c.key}=${c.confidence.toFixed(2)}`).join(', ') || 'nenhum'
      })`,
    );
    this.name = 'ParserNotFoundError';
  }
}

/**
 * Factory/Registry: escolhe o parser pela maior confiança de detecção, ou pela
 * chave explícita (quando o usuário indica a corretora no upload).
 */
export class ParserRegistry {
  private readonly parsers = new Map<string, StatementParser>();

  constructor(
    parsers: readonly StatementParser[] = [],
    private readonly minConfidence = 0.6,
  ) {
    parsers.forEach((p) => this.register(p));
  }

  register(parser: StatementParser): this {
    if (this.parsers.has(parser.key)) throw new Error(`Parser duplicado: ${parser.key}`);
    this.parsers.set(parser.key, parser);
    return this;
  }

  keys(): string[] {
    return [...this.parsers.keys()];
  }

  resolve(doc: ExtractedDocument, explicitKey?: string): StatementParser {
    if (explicitKey) {
      const parser = this.parsers.get(explicitKey);
      if (!parser) throw new Error(`Parser desconhecido: ${explicitKey}`);
      return parser;
    }
    const ranked = [...this.parsers.values()]
      .map((parser) => ({ parser, confidence: parser.detect(doc).confidence }))
      .sort((a, b) => b.confidence - a.confidence);
    const best = ranked[0];
    if (!best || best.confidence < this.minConfidence) {
      throw new ParserNotFoundError(ranked.slice(0, 3).map((r) => ({ key: r.parser.key, confidence: r.confidence })));
    }
    return best.parser;
  }
}
