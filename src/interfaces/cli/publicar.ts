/**
 * Recalcula a carteira consolidada e publica o read model lido pelo frontend.
 * (Importar, classificar e aplicar pendências já publicam automaticamente.)
 *
 *   npm run publicar
 */
import { createContainer } from './container.js';

const c = await createContainer();
try {
  const { summary } = await c.publish.execute(c.userId);
  console.log(
    `Publicado: ${summary.positionsCount} ativos em ${summary.accountsCount} contas, total bruto R$ ${summary.totalGross}, ` +
      `${summary.pendingCount} pendências (posição de ${summary.asOfDate}).`,
  );
} finally {
  await c.handle.close();
}
