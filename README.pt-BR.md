# AnalistaFin

Consolidação de investimentos: importa extratos de várias instituições, padroniza ativos e
posições, e consolida a carteira em visões por classe, estratégia, renda fixa por indexador (pós, pré,
inflação), liquidez, geografia e moeda.
A Fase 2 adiciona os motores de recomendação (novos aportes e rebalanceamento).

## Arquitetura

Hexagonal / Clean Architecture, TypeScript estrito, sem `number` em cálculos financeiros (`decimal.js`).

```
src/domain/          regras puras: Money, ativos, taxonomia + classificador, TargetAllocation,
                     visões de alocação, contratos dos motores de recomendação
src/application/     casos de uso + portas: ingestão (parse → revisão), gravação, consolidação,
                     pendências, publicação do read model
src/infrastructure/  extratores (PDF/XLSX/CSV), parsers por instituição, Drizzle (PGlite/Postgres),
                     cadastro CVM
src/interfaces/cli/  linha de comando (composition root em container.ts)
src/interfaces/edge/ entrada da Edge Function de simulação (empacotada em supabase/functions/simular)
db/migrations/       schema portável (PGlite local e Supabase)
supabase/migrations/ camada só do Supabase: Auth, RLS, hardening, RPCs save_goal/get_simulation_input
docs/LOVABLE.md      contrato de dados + prompt do frontend
```

Fluxo: `extrato → extrator → parser → ParsedStatement (revisão) → normalização → carteira →
consolidação → read model (portfolio_*) → frontend`.

## Fontes suportadas

| Instituição | Arquivo | Parser |
|---|---|---|
| XP | planilha "Sua carteira" (.xlsx) | `xp.carteira.xlsx` |
| BTG Pactual | "Visão 360°" (PDF) | `btg.visao-360` |
| Banco Daycoval | Extrato consolidado (PDF) | `daycoval.extrato-consolidado` |
| Banco Inter (PF) | Relatório consolidado mensal (PDF) | `inter.relatorio-consolidado` |
| Banco Inter (PJ) | Extrato de posição de RF (PDF) | `inter.renda-fixa.posicao` |
| Qualquer (C6, cripto…) | modelo manual `templates/posicoes-manuais.csv` | `manual.posicoes` |

## Comandos

```bash
npm install
npm test                                   # testes (os de tests/local usam seus extratos reais, se presentes)
npm run parse -- <arquivo>                 # dry-run: mostra o que seria importado
npm run import -- <arquivos...>            # importa e grava (idempotente); --aceitar-avisos, --titular PF|PJ
npm run carteira                           # visões consolidadas no terminal (--liquido, --dimensao X)
npm run classificar -- <ticker|nome> <DIMENSAO> <CODIGO>   # override (--remover, --buckets, --recalcular)
npm run cvm:baixar                         # cadastro de fundos da CVM (sugestão de prazo de resgate)
npm run pendencias -- --gerar              # CSV de pendências para revisão (data/pendencias.csv)
npm run pendencias -- --aplicar [arquivo]  # aplica a coluna "decisao" e republica
npm run publicar                           # republica o read model do frontend
npm run objetivo -- --gerar PF            # CSV com os buckets e o % atual para preencher os alvos
npm run objetivo -- --aplicar data/objetivo-PF.csv   # valida (soma 100% por dimensão) e salva
npm run aporte -- 5000 [--carteira PJ] [--liquido]  # simula a distribuição de um aporte
npm run rebalancear -- [--carteira PJ] [--total]    # simula o rebalanceamento (só fora da banda; --total = tudo ao alvo)
npm run build:edge                         # regenera supabase/functions/simular/engine.js a partir do motor
```

Banco: sem `DATABASE_URL` usa PGlite local (`data/pglite`). Com `DATABASE_URL` usa o Supabase
(veja `.env.example`).

## Carga no Supabase (uma vez)

1. Crie seu usuário: Supabase → Authentication → Users → *Add user* (ou cadastre-se no app do Lovable).
2. Em `.env`, preencha `DATABASE_URL` com a string do **Session pooler** (Dashboard → Connect).
3. Importe e aplique as decisões:
   ```bash
   npm run import -- "Inter PJ.pdf" Daycoval.pdf XP.xlsx BTG.pdf "Inter PF.pdf" data/manual/C6.csv data/manual/Bitcoin.csv
   npm run pendencias -- --aplicar data/decisoes.csv
   npm run pendencias -- --aplicar data/pendencias.csv
   ```
   As decisões usam a chave natural do ativo, então o mesmo CSV vale no banco local e no Supabase.

## Edge Function `simular`

O frontend simula aporte e rebalanceamento pela função `supabase/functions/simular`, que roda o
**mesmo** motor do domínio, empacotado em `engine.js` (`npm run build:edge`, não editar à mão;
`tests/integration/simulate` garante paridade com o CLI). Depois de mudar o motor:
`npm run build:edge` e publique a função de novo (`index.ts`, `engine.js` e `deno.json`,
`verify_jwt` ligado). Contrato e prompts do Lovable em `docs/LOVABLE.md`.

## Privacidade

Extratos reais, `data/` e `.env` ficam fora do git. Testes usam fixtures anonimizadas; CPF/CNPJ
dos extratos só é usado para inferir PF/PJ e nunca é armazenado; números de conta são mascarados.
