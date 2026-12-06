/**
 * Baixa o "Extrato de Informações" de fundos da CVM (dados abertos, gratuito) para data/cvm.
 * Usado para sugerir prazos de resgate (D+N) de fundos na lista de pendências.
 *
 *   npm run cvm:baixar
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CVM_DATA_DIR, CVM_EXTRATO_URL, CvmFundRegistry } from '../../infrastructure/market-data/CvmFundRegistry.js';

const year = new Date().getFullYear();
mkdirSync(CVM_DATA_DIR, { recursive: true });
for (const y of [year - 1, year]) {
  const url = CVM_EXTRATO_URL(y);
  const res = await fetch(url);
  if (!res.ok) {
    console.log(`${url}: HTTP ${res.status} — ignorado`);
    continue;
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  writeFileSync(join(CVM_DATA_DIR, `extrato_fi_${y}.csv`), bytes);
  console.log(`${url}: ${(bytes.length / 1e6).toFixed(1)} MB`);
}
console.log(`Fundos no cadastro: ${CvmFundRegistry.load().size}`);
