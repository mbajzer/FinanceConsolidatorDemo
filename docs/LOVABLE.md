# Frontend no Lovable — contrato de dados e prompt

O frontend da Fase 1 é **somente leitura**: exibe a carteira consolidada que o backend
(TypeScript, este repositório) calcula e publica no Supabase. Nenhuma regra de negócio vive no
frontend — ele lê tabelas prontas (`portfolio_*`), protegidas por RLS por usuário.

## Conexão

| Item | Valor |
|---|---|
| Projeto Supabase | `AnalistaFin` (`<PROJECT_REF>`, São Paulo) |
| URL | `https://<PROJECT_REF>.supabase.co` |
| Chave publicável | `<PUBLISHABLE_KEY>` |

A chave publicável é pública por design (vai no navegador); o que protege os dados é o RLS.
**Nunca** use a `service_role`/secret key no frontend.

Autenticação: Supabase Auth com e-mail e senha. O cadastro cria automaticamente o perfil em
`public.users` (trigger `on_auth_user_created`).

## Tabelas que o frontend lê

Todas filtradas pelo RLS (`user_id = auth.uid()`) — o frontend **não** precisa filtrar por usuário.
Valores monetários em R$ (numeric), percentuais em pontos (0–100).

### `portfolio_summary` — 1 linha por usuário
| coluna | tipo | uso |
|---|---|---|
| `as_of_date` | date | data da foto mais recente da carteira |
| `total_gross` / `total_net` | numeric | patrimônio bruto / líquido de IR-IOF provisionados |
| `cash` | numeric | caixa (saldo em conta + proventos a receber) — **já incluído** no total |
| `positions_count`, `accounts_count`, `pending_count` | int | KPIs |
| `warnings` | jsonb (string[]) | avisos a destacar (ex.: conta com posição defasada) |
| `published_at` | timestamptz | quando o backend publicou |

### `portfolio_allocations` — visões analíticas
Uma linha por bucket de cada dimensão **e escopo**. Soma de `gross_value` de uma dimensão no
escopo `TOTAL` = `total_gross`. **Sempre filtre por `scope`**: sem o filtro cada bucket aparece
três vezes.
| coluna | tipo | uso |
|---|---|---|
| `scope` | text | `TOTAL` (PF + PJ, visão geral), `PF` ou `PJ` (cada carteira — base das telas de objetivo) |
| `dimension` | enum | `ASSET_CLASS` (classe), `STRATEGY` (estratégia), `RF_INDEXER` (renda fixa por indexador), `GEOGRAPHY`, `LIQUIDITY`, `CURRENCY` |
| `bucket_code` / `bucket_name` | text | código e rótulo para exibição; `__NAO_CLASSIFICADO__` = sem classificação |
| `gross_value` / `net_value` | numeric | valor no bucket |
| `weight_pct_gross` / `weight_pct_net` | numeric | peso % no total |
| `assets_count` | int | nº de ativos no bucket |
| `sort_order` | int | ordem de exibição (maior valor primeiro; não classificado por último) |

**`RF_INDEXER` — renda fixa por indexador.** Buckets `POS_FIXADO` (CDI/Selic), `PREFIXADO`,
`INFLACAO` (IPCA/IGP-M), `MULTI_INDEXADOR` (fundos/planos de RF que combinam os três) e `FORA_RF`
(tudo que não é renda fixa local — mantém a soma = 100%). Trate a lista de buckets como dinâmica:
novos buckets podem surgir, então nunca fixe os códigos no frontend além de `FORA_RF`.
Para a visão "dentro da renda fixa", exclua `FORA_RF` e recalcule o % sobre a soma restante;
mostre também o % sobre o patrimônio total (`weight_pct_gross`).

### `portfolio_positions` — uma linha por ativo (consolidado entre contas)
| coluna | uso |
|---|---|
| `name`, `ticker`, `asset_type` | identificação (`asset_type`: STOCK, FII, ETF, BDR, TREASURY, FIXED_INCOME, FUND, PENSION, CRYPTO, CASH, OTHER) |
| `accounts` (jsonb string[]), `holder_types` (jsonb string[]) | contas que detêm o ativo; PF/PJ |
| `quantity`, `cost_basis` | podem ser nulos (o extrato não informou) — exibir "—" |
| `gross_value`, `net_value`, `weight_pct` | valores e peso na carteira |
| `issuer`, `indexer`, `rate_type`, `rate`, `maturity_date`, `tax_exempt` | renda fixa (nulos para os demais) |
| `liquidity_days` | prazo de resgate D+N, quando conhecido |
| `asset_class_code/name`, `strategy_code/name`, `rf_indexer_code/name`, `geography_code/name`, `liquidity_code/name`, `currency_code/name` | classificação por dimensão (nulo = pendente) |

Formatação da taxa: `PCT_OF_INDEX` → "110% CDI"; `INDEX_PLUS_SPREAD` → "IPCA + 6,50%"; `FIXED` → "Pré 15,00%".
`tax_exempt` nulo = isenção não informada.

### `portfolio_accounts` — contas (instituição + titular)
`label`, `institution`, `holder_type` (PF/PJ), `as_of_date`, `gross_value`, `lag_days`
(dias de defasagem em relação à foto mais recente — destacar se > 7).

### `portfolio_pending` — o que falta classificar
`asset_label`, `gross_value`, `kind` (`PRAZO_RESGATE` | `CLASSIFICACAO` | `ISENCAO_IR`), `dimension`,
`suggestion`, `confidence` (ALTA/MEDIA/BAIXA), `source`. Somente leitura na Fase 1 (resolução via
CSV no backend: `npm run pendencias`).

## Como os dados chegam lá

```
extratos (PDF/XLSX/CSV) ──npm run import──► Supabase (tabelas normalizadas)
                                              │
                         consolidação em TS ──┴─► portfolio_* (read model) ──► Lovable
```
Cada `import`, `classificar` ou `pendencias --aplicar` republica o read model automaticamente.

---

## Prompt para colar no Lovable

```text
Crie um app web "AnalistaFin — Carteira Consolidada" em React + TypeScript + Tailwind + shadcn/ui,
com gráficos em Recharts, conectado ao meu Supabase existente:
- URL: https://<PROJECT_REF>.supabase.co
- Chave publicável (anon/publishable): <PUBLISHABLE_KEY>
NÃO crie tabelas, migrations nem políticas: o banco já existe e é alimentado por outro sistema.
O app é SOMENTE LEITURA nas tabelas portfolio_* (nunca insert/update/delete nelas).
O RLS já filtra por usuário — não filtre por user_id manualmente.

Idioma pt-BR. Moeda: R$ com Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).
Datas dd/mm/aaaa. Percentuais com 2 casas e vírgula. Tema claro/escuro.
Não exibir recomendações de investimento (esta fase é só visualização).

1) Autenticação: login e cadastro com e-mail/senha (Supabase Auth), rota protegida, botão sair.

2) Página "Visão geral" (home):
   - Lê 1 linha de portfolio_summary. Se não houver linha, mostrar estado vazio:
     "Sua carteira ainda não foi importada".
   - Cards de KPI: Patrimônio (total_gross ou total_net conforme alternador Bruto/Líquido),
     Caixa (cash), Ativos (positions_count), Contas (accounts_count),
     Posição em (as_of_date), Pendências (pending_count, link para a página de pendências).
   - Se warnings (array de strings) não estiver vazio, mostrar um alerta amarelo com cada aviso.
   - Abas por dimensão de portfolio_allocations (SEMPRE com scope = 'TOTAL'): "Classe" (ASSET_CLASS), "Estratégia" (STRATEGY),
     "Renda Fixa" (RF_INDEXER), "Liquidez" (LIQUIDITY), "Geografia" (GEOGRAPHY), "Moeda" (CURRENCY).
     Em cada aba: gráfico de rosca + tabela (bucket_name, valor, %, nº de ativos), ordenados por
     sort_order. Usar gross_value/weight_pct_gross ou net_value/weight_pct_net conforme o
     alternador Bruto/Líquido. A linha com bucket_code = "__NAO_CLASSIFICADO__" deve aparecer em
     cinza neutro e por último. Clicar num bucket leva à página de posições filtrada por ele.
   - Aba "Renda Fixa" (dimension = RF_INDEXER) é especial: o gráfico mostra todos os buckets
     EXCETO bucket_code = "FORA_RF" (hoje: Pós-fixado, Prefixado, Inflação e Multi-indexador),
     com duas colunas de %: "% da renda fixa" (valor / soma dos buckets exceto FORA_RF) e
     "% do patrimônio" (weight_pct_gross). Mostrar como KPI o total em renda fixa. Abaixo, uma
     tabela cruzada a partir de portfolio_positions (linhas com rf_indexer_code preenchido e
     diferente de FORA_RF): linhas = asset_class_name, colunas = um por rf_indexer_name + Total,
     células = soma de gross_value (ou net_value). Não fixe as colunas no código: derive dos dados.
   - Tabela de contas (portfolio_accounts): label, institution, holder_type, as_of_date,
     gross_value. Badge "desatualizada" quando lag_days > 7.

3) Página "Posições": tabela de portfolio_positions com busca por nome/ticker, filtros por
   classe, estratégia, indexador da renda fixa (rf_indexer_name), liquidez, geografia, moeda
   (usar as colunas *_name; nulo = "Pendente"), asset_type e conta (accounts é um array de
   strings). Colunas: Ativo (name + ticker), Classe, Indexador (rf_indexer_name; vazio quando
   rf_indexer_code = FORA_RF), Estratégia, Liquidez, Valor bruto, Valor líquido, Peso %,
   Vencimento, Taxa.
   Taxa: rate_type PCT_OF_INDEX → "{rate}% {indexer}", INDEX_PLUS_SPREAD → "{indexer} + {rate}%",
   FIXED → "Pré {rate}%"; vazio quando nulo. Badge "Isento IR" quando tax_exempt = true.
   quantity e cost_basis podem ser nulos → "—". Ordenação padrão por gross_value desc.
   Ao clicar numa linha, abrir um painel lateral com todos os campos da posição.

4) Página "Pendências": lista de portfolio_pending agrupada por kind
   (PRAZO_RESGATE = "Prazo de resgate", CLASSIFICACAO = "Classificação", ISENCAO_IR = "Isenção de IR"),
   mostrando asset_label, gross_value, dimension, suggestion, confidence (badge colorido:
   ALTA verde, MEDIA amarelo, BAIXA cinza) e source. Somente leitura, com um texto explicando que
   as pendências são resolvidas na importação de dados.

Use o cliente Supabase com tipos gerados do banco. Layout responsivo com menu lateral
(Visão geral, Posições, Pendências) e o nome do usuário no topo.
```

---

# Fase 2 — Objetivos e simulações

O frontend passa a **gravar uma única coisa**: o objetivo de cada carteira (PF e PJ separadas),
sempre pela RPC `save_goal`. As simulações rodam na Edge Function `simular`, que executa o mesmo
motor do backend (`src/domain/recommendation`) e **não grava nada**. Não há histórico de simulações.

## Contrato

### Leitura do objetivo ativo
- `goals`: `id`, `holder_type` (PF/PJ), `name`, `rebalance_band_pct` (banda em p.p.),
  `min_order_amount` (R$), `constraints` (jsonb `{ lockedAssetTypes: string[], lockedNamePatterns: string[], allowLossSales: boolean }`),
  `is_active`. No máximo um objetivo ativo por carteira; os antigos ficam com `is_active = false`.
- `goal_target_allocations`: `goal_id`, `dimension`, `bucket_id`, `target_pct`, `min_pct`, `max_pct`
  (min/max nulos = alvo ± banda).
- `allocation_buckets`: `id`, `dimension`, `code`, `name`, `sort_order`, `user_id` (nulo = do sistema).
  A lista é dinâmica: **não fixe os códigos** no frontend.

Leitura em uma chamada:
```ts
supabase.from('goals')
  .select('*, goal_target_allocations(dimension, target_pct, min_pct, max_pct, allocation_buckets(code, name, sort_order))')
  .eq('holder_type', 'PF').eq('is_active', true).maybeSingle()
```

### Gravação: `rpc('save_goal')`
Substitui o objetivo ativo da carteira numa única transação. Gravar direto em `goals` ou
`goal_target_allocations` falha, porque a soma = 100% é verificada no commit.
```ts
const { data: goalId, error } = await supabase.rpc('save_goal', {
  p_holder_type: 'PF',                 // 'PF' | 'PJ'
  p_name: 'Objetivo PF',
  p_band_pct: 5,                       // banda de tolerância em p.p.
  p_min_order_amount: 1000,            // ordens menores são descartadas
  p_allow_loss_sales: false,           // permitir vender com prejuízo?
  p_locked_asset_types: ['PENSION', 'CRYPTO'],   // tipos que nunca são vendidos
  p_locked_name_patterns: ['FMP', 'FGTS'],       // trecho do nome (ignora acento e caixa)
  p_targets: [                          // todas as linhas de cada dimensão escolhida; soma 100 por dimensão
    { dimension: 'STRATEGY', bucket_code: 'LIQUIDEZ', target_pct: 30 },
    { dimension: 'RF_INDEXER', bucket_code: 'POS_FIXADO', target_pct: 30, min_pct: 25, max_pct: 40 },
  ],
});
// error.message vem em pt-BR, pronto para exibir (ex.: "Alvos de STRATEGY somam 90 (esperado 100)")
```
Tipos aceitos nas travas: STOCK, FII, ETF, BDR, TREASURY, FIXED_INCOME, FUND, PENSION, CRYPTO, CASH, OTHER.

### % atual de cada carteira
`portfolio_allocations` com `scope = 'PF'` (ou `'PJ'`) e a dimensão desejada (`weight_pct_gross`).

### Simulação: Edge Function `simular`
```ts
const { data, error } = await supabase.functions.invoke('simular', {
  body: { holderType: 'PF', kind: 'CONTRIBUTION', amount: '5000.00', basis: 'GROSS' },
  // REBALANCE: { holderType, kind: 'REBALANCE', mode: 'BAND_ONLY' | 'FULL', basis }
});
// Em erro (status ≠ 2xx): const body = await error.context.json() → { error: CODE, message }
```
| status | `error` | quando |
|---|---|---|
| 400 | `INVALID_REQUEST` | corpo inválido, valor de aporte ausente ou ≤ 0 |
| 401 | `UNAUTHENTICATED` | sem login |
| 422 | `GOAL_NOT_DEFINED` | carteira sem objetivo: levar à tela de Objetivos |
| 422 | `EMPTY_PORTFOLIO` | carteira sem posições importadas |
| 422 | `INVALID_GOAL` | objetivo inconsistente |
| 500 | `DATA_ERROR` / `INTERNAL` | falha inesperada |

`mode`: `BAND_ONLY` (padrão) só mexe no que saiu da banda; `FULL` leva tudo ao alvo.
`basis`: `GROSS` (padrão) ou `NET` (valores líquidos de IR provisionado).

Resposta (**todos os valores numéricos vêm como string decimal**, ex. `"1234.56"`, para não perder
precisão; converta só na hora de exibir):
```jsonc
{
  "kind": "CONTRIBUTION" | "REBALANCE",
  "holderType": "PF", "goalName": "…", "asOfDate": "2026-09-30", "basis": "GROSS",
  "total": "…",                        // patrimônio de referência (no aporte, já inclui o aporte)
  "totalBought": "…",
  // só CONTRIBUTION:
  "contribution": "…", "unallocated": "…",   // unallocated > 0 = sobra que não virou ordem
  // só REBALANCE:
  "mode": "BAND_ONLY", "withinBands": true, // withinBands com orders vazio = nada a fazer
  "totalSold": "…", "netCashFlow": "…",     // netCashFlow = vendas − compras (≈ 0)
  "estimatedTax": "…",                      // IR estimado das vendas
  "orders": [{
    "side": "BUY" | "SELL", "amount": "…",
    "label": "Pós-fixado · Liquidez",       // combinação de buckets (célula)
    "virtual": false,                       // true = nenhum ativo da carteira nesta combinação; o usuário escolhe um
    "buckets": { "RF_INDEXER": { "code": "POS_FIXADO", "name": "Pós-fixado" }, "STRATEGY": { … } },
    "rationale": "Pós-fixado: 22,0% → alvo 30,0% | Liquidez: 25,1% → alvo 30,0%",
    "buyCandidates": [{ "assetId": "…", "name": "…", "currentValue": "…", "liquidityDays": 1 }], // BUY: ativos já na carteira, maiores primeiro (liquidityDays pode ser null)
    "sells": [{ "assetId": "…", "name": "…", "amount": "…", "estimatedTax": "…" | null,           // SELL: de onde tirar, já na ordem sugerida
                "taxBasis": "tabela regressiva: 15% (acima de 720 dias)", "notes": ["resgate em D+30"] }]
  }],
  "allocation": [{ "dimension": "RF_INDEXER", "buckets": [{
    "code": "POS_FIXADO", "name": "Pós-fixado",
    "currentValue": "…", "afterValue": "…", "currentPct": "22.0123", "afterPct": "29.9", "targetPct": "30",
    "bandMin": "25", "bandMax": "35", "status": "UNDER" | "WITHIN" | "OVER"   // status = antes da simulação
  }] }],
  "blocked": [{ "assetId": "…", "name": "…", "value": "…", "reason": "tipo PENSION travado para venda" }], // só REBALANCE
  "warnings": ["…"]
}
```
`estimatedTax: null` = IR não estimável (o extrato não informa custo nem provisão).

---

## Prompts da Fase 2 para colar no Lovable

Cole **um por vez**, na ordem, e confira cada tela antes de passar ao próximo.

### Prompt 0 — correção da Visão geral (obrigatório)

```text
Correção: a tabela portfolio_allocations ganhou a coluna scope ('TOTAL' | 'PF' | 'PJ'), e hoje
cada bucket aparece 3 vezes. Em TODA leitura de portfolio_allocations já existente (Visão geral
e qualquer outra tela), adicione .eq('scope', 'TOTAL'). Não mude mais nada.
Depois, no topo da Visão geral, adicione um seletor "Carteira: Consolidada | PF | PJ" que troca
o scope usado nas abas de alocação (Consolidada = 'TOTAL'). Os KPIs de portfolio_summary
continuam sempre consolidados.
```

### Prompt 1 — tela Objetivos

```text
Crie a página "Objetivos" (item no menu lateral, depois de Pendências) para definir a alocação-alvo
de cada carteira. Siga as mesmas regras gerais do resto do app (pt-BR, R$, Supabase existente, sem
criar tabelas nem migrations). A ÚNICA escrita permitida é supabase.rpc('save_goal', …); nunca faça
insert/update/delete em goals ou goal_target_allocations.

Layout:
- Abas "PF" e "PJ" (holder_type). Cada aba é independente.
- Ao abrir uma aba, carregue em paralelo:
  a) o objetivo ativo:
     supabase.from('goals').select('*, goal_target_allocations(dimension, target_pct, min_pct, max_pct,
       allocation_buckets(code, name, sort_order))').eq('holder_type', aba).eq('is_active', true).maybeSingle()
  b) os buckets: supabase.from('allocation_buckets').select('id, dimension, code, name, sort_order, user_id')
     .in('dimension', ['RF_INDEXER', 'STRATEGY']).order('sort_order'). Se houver dois buckets com o
     mesmo dimension+code, use o que tem user_id preenchido. A lista é dinâmica: nunca fixe códigos.
  c) a alocação atual da carteira: supabase.from('portfolio_allocations')
     .select('dimension, bucket_code, bucket_name, gross_value, weight_pct_gross')
     .eq('scope', aba).in('dimension', ['RF_INDEXER', 'STRATEGY']).
- Se não houver objetivo ativo, mostre o aviso "Esta carteira ainda não tem objetivo" e o
  formulário preenchido com os padrões abaixo, com todos os alvos em 0.

Formulário:
1. Nome do objetivo (texto; padrão "Objetivo PF" / "Objetivo PJ").
2. Dois cartões de dimensão: "Renda fixa por indexador" (RF_INDEXER) e "Estratégia" (STRATEGY).
   Cada um tem um switch "Usar esta dimensão", ligado se o objetivo tiver alvos nela (num objetivo
   novo, os dois começam ligados). Pelo menos uma dimensão precisa estar ligada.
   Dentro do cartão, uma linha por bucket da dimensão, na ordem de sort_order:
   - nome do bucket;
   - "% atual" (weight_pct_gross do item c; 0 se não existir) e o valor em R$ em texto menor;
   - input "Alvo %" (número de 0 a 100, aceita vírgula, 2 casas), preenchido com o alvo salvo (0 se não houver);
   - inputs opcionais "Mín %" e "Máx %", escondidos atrás de um botão "Banda personalizada" em cada
     linha; vazios = alvo ± banda geral; validar Mín ≤ Alvo ≤ Máx;
   - uma barra horizontal comparando atual × alvo.
   Rodapé do cartão: "Soma: 87,00%" ao vivo. Quando ≠ 100 (tolerância 0,01), em vermelho, com o
   texto "faltam 13,00%" ou "sobram 4,00%"; quando = 100, em verde. Botão "Distribuir o restante",
   que joga a diferença no bucket selecionado.
   Em RF_INDEXER, mostre a dica: "FORA_RF representa o que não é renda fixa (ações, FIIs,
   cripto…) e também precisa de alvo para a soma fechar 100%".
3. Parâmetros:
   - Banda de rebalanceamento (p.p., padrão 5), com a dica "o rebalanceamento só age quando um bucket sai de alvo ± banda";
   - Ordem mínima (R$, padrão 1.000,00), com a dica "sugestões menores que isso são descartadas";
   - Switch "Permitir vender com prejuízo" (padrão desligado);
   - Travas de venda: checkboxes de tipos de ativo com rótulos em pt-BR
     (PENSION Previdência, CRYPTO Cripto, FUND Fundos, FIXED_INCOME Renda fixa privada,
     TREASURY Tesouro, STOCK Ações, FII FIIs, ETF ETFs, BDR BDRs, OTHER Outros; padrão: Previdência e Cripto),
     mais um campo de tags "Trechos do nome travados" (padrão: FMP, FGTS), com a dica "ativos cujo
     nome contém o trecho nunca são vendidos".
4. Botão "Salvar objetivo", desabilitado enquanto alguma dimensão ligada não somar 100 ou houver
   erro de validação. Ao salvar, chame:
   supabase.rpc('save_goal', {
     p_holder_type: aba, p_name, p_band_pct, p_min_order_amount, p_allow_loss_sales,
     p_locked_asset_types: string[], p_locked_name_patterns: string[],
     p_targets: [ para CADA bucket de CADA dimensão ligada, inclusive os que estão em 0:
                  { dimension, bucket_code: code, target_pct, min_pct?, max_pct? } ]
   })
   Envie os números como number (ponto decimal). Em erro, mostre error.message num toast vermelho
   (a mensagem já vem em pt-BR). Em sucesso, mostre o toast "Objetivo salvo" e recarregue a aba.
   Avise antes de sair da página se houver alterações não salvas.
- Botão secundário "Simular aporte", que leva à página de simulação com a carteira da aba selecionada.
```

### Prompt 2 — tela Simular aporte

```text
Crie a página "Simular aporte" (menu lateral, abaixo de Objetivos). Ela NÃO grava nada: chama a
Edge Function existente "simular" com supabase.functions.invoke. Não crie nem altere funções do
Supabase.

Entrada (formulário no topo):
- Carteira: PF | PJ (padrão PF; aceitar ?carteira=PJ na URL).
- Valor do aporte em R$ (máscara de moeda pt-BR; obrigatório, > 0).
- Base: Bruto | Líquido (GROSS | NET; padrão Bruto).
- Botão "Simular".
Chamada:
  const { data, error } = await supabase.functions.invoke('simular', {
    body: { holderType, kind: 'CONTRIBUTION', amount: valor como string com ponto ("5000.00"), basis } })
Em erro: const body = await error.context?.json?.().catch(() => null);
  - body.error === 'GOAL_NOT_DEFINED' → card "Defina o objetivo desta carteira" com botão para a
    página Objetivos (mesma carteira);
  - 'EMPTY_PORTFOLIO' → card "Esta carteira não tem posições importadas";
  - outros → toast com body.message (ou "Falha na simulação").
Todos os números da resposta são STRINGS decimais: use Number() apenas para formatar e plotar.

Resultado:
1. Cabeçalho: objetivo (goalName), posição em (asOfDate, dd/mm/aaaa) e os KPIs Aporte (contribution),
   Patrimônio após o aporte (total) e Total em compras (totalBought). Se Number(unallocated) > 0,
   mostre o alerta "R$ X não foram alocados (ordens abaixo do mínimo)".
2. "Ordens sugeridas": lista de cards, um por item de orders (todos BUY), na ordem recebida:
   - título = label, valor = amount em destaque, badges com buckets[dim].name;
   - rationale em texto pequeno;
   - se virtual = true, badge âmbar "Sem ativo na carteira — escolha um produto";
   - senão, a seção "Onde aportar" com buyCandidates: name, valor atual (currentValue) e liquidez
     ("D+{liquidityDays}", ou "—" quando null). Deixe claro que são ativos que já estão na
     carteira, listados para facilitar a escolha, e não uma recomendação de produto.
3. "Antes × depois": uma seção por item de allocation (título: RF_INDEXER = "Renda fixa por
   indexador", STRATEGY = "Estratégia", outros = o próprio código). Para cada bucket, barras
   lado a lado de currentPct e afterPct, com uma linha marcando targetPct e a faixa
   bandMin–bandMax sombreada. Abaixo, uma tabela com Atual %, Depois %, Alvo %, Valor atual,
   Valor depois e status (UNDER "abaixo", WITHIN "na banda", OVER "acima", referente ao estado atual).
4. warnings: alerta amarelo com a lista, se houver.
5. Rodapé fixo: "Simulação educacional baseada nos seus próprios alvos. Não é recomendação de
   investimento." Botão "Copiar ordens", que copia um resumo em texto (label, valor e o 1º candidato).
Use skeletons durante o carregamento. Nada é salvo.
```

### Prompt 3 — tela Simular rebalanceamento

```text
Crie a página "Simular rebalanceamento" (menu lateral, abaixo de Simular aporte), no mesmo padrão
visual da página Simular aporte e reaproveitando seus componentes (cards de ordem, Antes × depois,
tratamento dos erros GOAL_NOT_DEFINED e EMPTY_PORTFOLIO). Ela NÃO grava nada.

Entrada:
- Carteira: PF | PJ (aceitar ?carteira=).
- Modo: "Só o que saiu da banda" (BAND_ONLY, padrão) | "Levar tudo ao alvo" (FULL), com um tooltip
  explicando a diferença.
- Base: Bruto | Líquido (GROSS | NET).
- Botão "Simular".
Chamada: supabase.functions.invoke('simular', { body: { holderType, kind: 'REBALANCE', mode, basis } }).
Os números da resposta são strings decimais.

Resultado:
1. Se withinBands = true e orders estiver vazio: card verde "Carteira dentro das bandas — nada a
   fazer", com o botão "Simular levando tudo ao alvo" (refaz com mode FULL); mostre apenas o
   Antes × depois.
2. KPIs: Patrimônio (total), Total vendido (totalSold), Total comprado (totalBought),
   IR estimado (estimatedTax) e Saldo de caixa (netCashFlow: vendas − compras; ~0).
3. "Vendas" (orders com side = SELL): cada card mostra label, amount, rationale e uma tabela de
   sells com as colunas Ativo (name), Valor (amount), IR estimado (estimatedTax; null → "não
   estimável", com tooltip = taxBasis), Base do IR (taxBasis, texto pequeno) e notes como badges
   (ex.: "resgate em D+30", "venda total da posição"; as que começam com "sem liquidez diária" em âmbar).
4. "Compras" (side = BUY), com os mesmos cards da página de aporte (buyCandidates, virtual).
   Mostre Vendas antes de Compras, com uma seta e a explicação "o caixa das vendas financia as compras".
5. "Antes × depois", igual ao da página de aporte.
6. "Posições travadas" (blocked): tabela recolhível com name, value e reason, com o texto
   "Não entram no rebalanceamento por regra do objetivo (travas ou prejuízo)" e um link para Objetivos.
7. warnings em alerta amarelo.
8. Rodapé: "IR estimado a partir do extrato (provisão, custo ou tabela regressiva); confira com
   sua corretora. Simulação educacional, não é recomendação de investimento."
```
