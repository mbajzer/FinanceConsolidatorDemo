/**
 * Ajusta a classificação de um ativo da carteira (override do usuário, sempre prevalece).
 *
 *   npm run classificar -- <ticker|trecho do nome> <DIMENSAO> <CODIGO>
 *   npm run classificar -- <ticker|trecho do nome> <DIMENSAO> --remover     (volta ao padrão)
 *   npm run classificar -- --buckets <DIMENSAO>                             (lista os códigos)
 *   npm run classificar -- --recalcular                                     (reaplica as regras padrão)
 *
 * Ex.: npm run classificar -- LFTS11 ASSET_CLASS TESOURO
 */
import { type AllocationDimension, ALLOCATION_DIMENSIONS } from '../../domain/classification/index.js';
import { createContainer } from './container.js';

const args = process.argv.slice(2);
const dimension = (raw: string | undefined): AllocationDimension => {
  const d = raw?.toUpperCase() as AllocationDimension;
  if (!ALLOCATION_DIMENSIONS.includes(d)) throw new Error(`Dimensão inválida: ${raw} (use ${ALLOCATION_DIMENSIONS.join(', ')})`);
  return d;
};

const c = await createContainer();
try {
  if (args[0] === '--recalcular') {
    const n = await c.classification.refreshDefaults();
    console.log(`Regras padrão reaplicadas a ${n} ativos (overrides do usuário preservados).`);
  } else if (args[0] === '--buckets') {
    const dim = dimension(args[1]);
    const buckets = await c.classification.buckets(c.userId, dim);
    console.table(buckets.map((b) => ({ codigo: b.code, nome: b.name })));
  } else {
    const [query, dim, code] = args;
    if (!query || !dim || !code) {
      console.error('Uso: npm run classificar -- <ticker|nome> <DIMENSAO> <CODIGO|--remover>');
      process.exit(1);
    }
    const result = await c.classification.override(c.userId, query, dimension(dim), code === '--remover' ? null : code);
    const label = result.asset.ticker ?? result.asset.name;
    console.log(result.bucket ? `${label}: ${dim} → ${result.bucket.name}` : `${label}: override de ${dim} removido (volta ao padrão)`);
  }
  if (args[0] !== '--buckets') await c.publish.execute(c.userId);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 2;
} finally {
  await c.handle.close();
}
