import { createHash } from 'node:crypto';
import { extname } from 'node:path';

/** Arquivo recebido para importação (independe de onde veio: CLI, upload HTTP, Storage). */
export interface SourceFile {
  readonly fileName: string;
  readonly mimeType: string;
  readonly bytes: Uint8Array;
  /** SHA-256 hex — chave de idempotência da importação. */
  readonly sha256: string;
}

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

export function toSourceFile(fileName: string, bytes: Uint8Array, mimeType?: string): SourceFile {
  return {
    fileName,
    bytes,
    mimeType: mimeType ?? MIME_BY_EXT[extname(fileName).toLowerCase()] ?? 'application/octet-stream',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}
