// Edge Function `chat-analista` (Deno): analista financeiro de IA sobre a carteira do usuário.
//
// POST { conversationId?: uuid, message: string }
//   →  text/event-stream de ChatStreamEvent (prompt.ts): `delta` com o texto conforme o modelo gera, `status`
//      enquanto ele consulta a carteira, e no fim `done` { conversationId, title, truncated } ou `error`.
//      Erros antes do modelo começar a responder (login, pedido inválido, conversa inexistente, limite de uso)
//      continuam vindo como JSON com o status HTTP.
//
// Exige login (verify_jwt + getUser). Tudo no banco passa pelo cliente com o JWT do usuário, então o RLS
// garante que cada um só lê as próprias conversas e a própria carteira. O navegador manda só a pergunta:
// o histórico vem de analyst_messages e a carteira, das tabelas portfolio_*, consultadas pelo modelo com as
// ferramentas de tools.ts apenas quando a pergunta precisa (tool use).
// O modelo é chamado pela API comercial da Anthropic: pelos termos comerciais, entradas e saídas da API não
// são usadas para treinar modelos. A chave fica só no secret ANTHROPIC_API_KEY.
import Anthropic from '@anthropic-ai/sdk';
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import {
  ChatRequestError, LIMITS, SYSTEM_PROMPT, conversationTitle, historyForModel, parseChatRequest, sseEvent,
  type ChatStreamEvent, type ChatTurn,
} from './prompt.ts';
import {
  POSITION_COLUMNS, TOOLS, TOOL_STATUS, ToolInputError, jsonStrings, parseAllocationInput, parsePositionsInput,
  selectPositions, type PositionRow, type ToolName,
} from './tools.ts';

const MODEL = 'claude-opus-5-5';
// O worker da Edge Function é encerrado aos 150 s de relógio (WallClockTime), com ou sem stream. A geração
// (todas as rodadas de ferramentas somadas) é interrompida antes disso para sobrar tempo de gravar a resposta
// parcial, marcada como truncada.
const GENERATION_BUDGET_MS = 130_000;
// Rodadas do modelo numa pergunta. Na última ele não pode mais chamar ferramentas e tem de responder.
const MAX_TURNS = 6;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
// Uma tentativa extra no máximo: o limite de tempo da Edge Function é curto.
const anthropic = apiKey ? new Anthropic({ apiKey, maxRetries: 1 }) : null;

// Entradas pequenas, mas com streaming a recomendação é transmiti-las sem buffer no servidor; a API então
// não valida a entrada contra o schema, e quem valida é parse*Input em tools.ts.
const tools: Anthropic.Beta.BetaTool[] = TOOLS.map((tool) => ({
  ...tool,
  input_schema: tool.input_schema as Anthropic.Beta.BetaTool.InputSchema,
  eager_input_streaming: true,
}));

function upstreamError(err: unknown): Response {
  if (err instanceof Anthropic.RateLimitError) {
    return json({ error: 'RATE_LIMITED', message: 'Muitas requisições ao modelo; tente em instantes' }, 429);
  }
  if (err instanceof Anthropic.AuthenticationError) {
    console.error('ANTHROPIC_API_KEY inválida');
    return json({ error: 'NOT_CONFIGURED', message: 'Credencial do modelo inválida' }, 503);
  }
  if (err instanceof Anthropic.BadRequestError) {
    console.error(err.message);
    return json({ error: 'INVALID_REQUEST', message: 'Pedido recusado pelo modelo' }, 400);
  }
  if (err instanceof Anthropic.APIError) {
    console.error(`Anthropic ${err.status}: ${err.message}`);
    return json({ error: 'UPSTREAM', message: 'O modelo está indisponível no momento' }, 502);
  }
  console.error(err);
  return json({ error: 'INTERNAL', message: 'Erro inesperado no analista' }, 500);
}

async function readAll<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await fetchPage(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data ?? []).length < 1000) return rows;
  }
}

/** Executa uma ferramenta com o cliente do usuário (RLS). Só leitura, só tabelas portfolio_*. */
async function runTool(supabase: SupabaseClient, name: string, input: unknown): Promise<unknown> {
  switch (name as ToolName) {
    case 'resumo_carteira': {
      const [{ data: summary, error }, accounts] = await Promise.all([
        supabase.from('portfolio_summary')
          .select('as_of_date,total_gross,total_net,cash,positions_count,accounts_count,pending_count,warnings')
          .order('as_of_date', { ascending: false }).order('published_at', { ascending: false }).limit(1).maybeSingle(),
        readAll((from, to) => supabase.from('portfolio_accounts')
          .select('institution,holder_type,as_of_date,gross_value,lag_days')
          .order('gross_value', { ascending: false }).order('account_id').range(from, to)),
      ]);
      if (error) throw new Error(error.message);
      if (!summary) return { carteira_importada: false };
      return {
        data_posicao: summary.as_of_date, patrimonio_bruto: summary.total_gross, patrimonio_liquido: summary.total_net,
        caixa: summary.cash, ativos: summary.positions_count, contas: summary.accounts_count,
        pendencias_classificacao: summary.pending_count, avisos: jsonStrings(summary.warnings),
        saldos_por_conta: accounts.map((a) => ({
          instituicao: a.institution, titular: a.holder_type, data_posicao: a.as_of_date,
          valor_bruto: a.gross_value, dias_defasagem: a.lag_days,
        })),
      };
    }
    case 'alocacao_carteira': {
      const { dimensao, escopo } = parseAllocationInput(input);
      const rows = await readAll((from, to) => supabase.from('portfolio_allocations')
        .select('bucket_code,bucket_name,gross_value,net_value,weight_pct_gross,weight_pct_net,assets_count')
        .eq('scope', escopo).eq('dimension', dimensao)
        .order('sort_order').order('bucket_code').range(from, to));
      return {
        dimensao, escopo,
        grupos: rows.map((r) => ({
          codigo: r.bucket_code, nome: r.bucket_name, valor_bruto: r.gross_value, valor_liquido: r.net_value,
          peso_bruto_pct: r.weight_pct_gross, peso_liquido_pct: r.weight_pct_net, ativos: r.assets_count,
        })),
      };
    }
    case 'buscar_posicoes': {
      const filters = parsePositionsInput(input);
      const rows = await readAll((from, to) => {
        let query = supabase.from('portfolio_positions').select(POSITION_COLUMNS);
        if (filters.classe) query = query.eq('asset_class_code', filters.classe);
        if (filters.tipo) query = query.eq('asset_type', filters.tipo);
        if (filters.indexador) query = query.eq('indexer', filters.indexador);
        return query.order('asset_id').range(from, to) as unknown as PromiseLike<
          { data: PositionRow[] | null; error: { message: string } | null }
        >;
      });
      return selectPositions(rows, filters);
    }
    default:
      throw new ToolInputError(`Ferramenta desconhecida: ${name}`);
  }
}

/**
 * Conteúdo da resposta que volta ao modelo na rodada seguinte. Se o modelo de reserva assumiu no meio da
 * resposta, o que veio antes do último bloco `fallback` só volta como texto (pensamento e chamadas de
 * ferramenta do modelo que recusou ficam de fora e não são executadas).
 */
function echoable(content: Anthropic.Beta.BetaContentBlock[]): Anthropic.Beta.BetaContentBlock[] {
  const cut = content.findLastIndex((block) => (block.type as string) === 'fallback');
  return cut < 0 ? content : content.filter((block, i) => i > cut || block.type === 'text');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED', message: 'Use POST' }, 405);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'UNAUTHENTICATED', message: 'Faça login para conversar com o analista' }, 401);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  // A chave pública (anon) passa pelo gateway, mas não é um usuário: exige login de verdade.
  const { data: auth } = await supabase.auth.getUser();
  const user = auth?.user;
  if (!user) return json({ error: 'UNAUTHENTICATED', message: 'Faça login para conversar com o analista' }, 401);

  if (!anthropic) return json({ error: 'NOT_CONFIGURED', message: 'ANTHROPIC_API_KEY não configurada' }, 503);

  let request;
  try {
    request = parseChatRequest(await req.json());
  } catch (err) {
    const message = err instanceof ChatRequestError ? err.message : 'Corpo JSON inválido';
    return json({ error: 'INVALID_REQUEST', message }, 400);
  }

  // Conversa existente: confirma que é do usuário (RLS) e carrega as últimas mensagens.
  let history: ChatTurn[] = [];
  let title = conversationTitle(request.message);
  if (request.conversationId) {
    const { data: conversation, error } = await supabase
      .from('analyst_conversations').select('id, title').eq('id', request.conversationId).maybeSingle();
    if (error) return json({ error: 'DATA_ERROR', message: error.message }, 500);
    if (!conversation) return json({ error: 'CONVERSATION_NOT_FOUND', message: 'Conversa não encontrada' }, 404);
    title = conversation.title;
    const { data: rows, error: rowsError } = await supabase
      .from('analyst_messages').select('role, content')
      .eq('conversation_id', request.conversationId)
      .order('id', { ascending: false })
      .limit(LIMITS.historyMessages * 2);
    if (rowsError) return json({ error: 'DATA_ERROR', message: rowsError.message }, 500);
    history = historyForModel(((rows ?? []) as ChatTurn[]).reverse());
  }

  // Cresce a cada rodada com a resposta do modelo e os resultados das ferramentas. Só a pergunta e a resposta
  // final são gravadas; as consultas de cada pergunta não entram no histórico das próximas.
  const messages: Anthropic.Beta.BetaMessageParam[] = [...history, { role: 'user', content: request.message }];
  const abort = new AbortController();
  const startTurn = (turn: number) => anthropic.beta.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    // O raciocínio do modelo não pode ser desligado e acontece antes do primeiro texto de cada rodada;
    // `low` mantém as rodadas de ferramentas dentro do limite de tempo da Edge Function.
    output_config: { effort: 'low' },
    // Se o classificador de segurança recusar, a API refaz o pedido no modelo de reserva indicado pela Anthropic,
    // no mesmo stream: o texto já enviado continua valendo e o modelo de reserva o completa.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    tools,
    // Última rodada: sem ferramentas, o modelo responde com o que já consultou.
    ...(turn === MAX_TURNS - 1 ? { tool_choice: { type: 'none' as const } } : {}),
    // Prompt caching (TTL de 5 min): o ponto explícito no system cobre ferramentas + instruções, iguais para
    // todos os pedidos; o automático (no nível do pedido) avança até o fim de `messages`, então o histórico e
    // as rodadas anteriores de ferramentas desta pergunta são lidos do cache.
    cache_control: { type: 'ephemeral' },
    system: [{ type: 'text', text: SYSTEM_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages,
  }, { signal: abort.signal });

  const startedAt = Date.now();
  let timedOut = false;
  const deadline = setTimeout(() => { timedOut = true; abort.abort(); }, GENERATION_BUDGET_MS);

  // Espera o primeiro evento antes de abrir o stream: falhas de conexão, credencial ou limite de uso
  // chegam aqui e ainda podem virar uma resposta JSON com o status HTTP certo.
  let stream = startTurn(0);
  let events = stream[Symbol.asyncIterator]();
  let first: IteratorResult<Anthropic.Beta.Messages.BetaRawMessageStreamEvent>;
  try {
    first = await events.next();
  } catch (err) {
    clearTimeout(deadline);
    if (timedOut) return json({ error: 'TIMEOUT', message: 'O analista demorou demais para responder.' }, 504);
    return upstreamError(err);
  }
  const firstEventMs = Date.now() - startedAt;

  const encoder = new TextEncoder();
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatStreamEvent) => {
        if (!cancelled) controller.enqueue(encoder.encode(sseEvent(event)));
      };
      const fail = (error: string, message: string) => {
        send({ type: 'error', error, message });
        if (!cancelled) controller.close();
      };

      let reply = '';
      let stopReason: string | null = null;
      // Para o log: rodadas, ferramentas chamadas, tempos e tokens somados de todas as rodadas.
      // Entrada: tokens sem cache, lidos do cache (custam ~10%) e gravados no cache (~125%).
      const usage = { inputTokens: 0, cacheRead: 0, cacheWrite: 0, outputTokens: 0 };
      const toolCalls: string[] = [];
      let model = '';
      let turns = 0;
      let firstTextMs: number | null = null;
      try {
        for (let turn = 0; ; turn++) {
          turns = turn + 1;
          let turnHasText = false;
          for (let next = first; !next.done; next = await events.next()) {
            const event = next.value;
            if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
              // Texto de uma rodada nova continua a resposta em outro parágrafo.
              const text = !turnHasText && reply ? `\n\n${event.delta.text}` : event.delta.text;
              turnHasText = true;
              firstTextMs ??= Date.now() - startedAt;
              reply += text;
              send({ type: 'delta', text });
            }
          }
          const message = await stream.finalMessage();
          model = message.model;
          stopReason = message.stop_reason;
          usage.inputTokens += message.usage.input_tokens;
          usage.cacheRead += message.usage.cache_read_input_tokens ?? 0;
          usage.cacheWrite += message.usage.cache_creation_input_tokens ?? 0;
          usage.outputTokens += message.usage.output_tokens;

          // max_tokens ou recusa no meio de uma chamada: a entrada pode estar cortada, então não executa.
          if (stopReason !== 'tool_use') break;
          const content = echoable(message.content);
          const calls = content.filter((block): block is Anthropic.Beta.BetaToolUseBlock => block.type === 'tool_use');
          if (calls.length === 0) break;

          send({ type: 'status', text: TOOL_STATUS[calls[0]!.name as ToolName] ?? 'Consultando sua carteira…' });
          toolCalls.push(...calls.map((call) => call.name));
          // Chamadas paralelas: todas executadas juntas e devolvidas numa única mensagem.
          const results = await Promise.all(calls.map(async (call): Promise<Anthropic.Beta.BetaToolResultBlockParam> => {
            try {
              return { type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(await runTool(supabase, call.name, call.input)) };
            } catch (err) {
              if (!(err instanceof ToolInputError)) console.error(`ferramenta ${call.name}:`, err);
              const message = err instanceof ToolInputError ? err.message : 'Falha ao consultar a carteira';
              return { type: 'tool_result', tool_use_id: call.id, content: message, is_error: true };
            }
          }));
          messages.push({ role: 'assistant', content }, { role: 'user', content: results });

          stream = startTurn(turn + 1);
          events = stream[Symbol.asyncIterator]();
          first = await events.next();
        }
      } catch (err) {
        // Estouro do orçamento de tempo: segue com o que já foi gerado, gravado como resposta truncada.
        if (!timedOut) {
          clearTimeout(deadline);
          if (cancelled) return;
          console.error(err instanceof Anthropic.APIError ? `Anthropic ${err.status}: ${err.message}` : err);
          return fail('UPSTREAM', 'A resposta do analista foi interrompida. Tente de novo.');
        }
      }
      clearTimeout(deadline);
      console.log(JSON.stringify({
        model, turns, toolCalls, firstEventMs, firstTextMs, totalMs: Date.now() - startedAt, stopReason, ...usage,
        timedOut, cancelled,
      }));
      if (cancelled) return;

      if (stopReason === 'refusal') return fail('REFUSED', 'O analista não pôde responder a esta pergunta.');
      reply = reply.trim();
      if (!reply) {
        return timedOut
          ? fail('TIMEOUT', 'O analista demorou demais para responder. Tente uma pergunta mais específica.')
          : fail('INTERNAL', 'O analista não retornou texto');
      }
      const truncated = timedOut || stopReason === 'max_tokens';

      // Só grava depois da resposta: uma falha do modelo não deixa pergunta sem resposta nem conversa vazia.
      let conversationId = request.conversationId;
      const created = !conversationId;
      if (!conversationId) {
        const { data: conversation, error } = await supabase
          .from('analyst_conversations').insert({ user_id: user.id, title }).select('id').single();
        if (error || !conversation) return fail('DATA_ERROR', error?.message ?? 'Falha ao criar a conversa');
        conversationId = conversation.id as string;
      }
      // Pergunta e resposta numa só instrução (atômica): a conversa nunca fica com a pergunta sem a resposta.
      // Em inserção em lote o PostgREST grava NULL (e não o DEFAULT) na coluna que falta numa das linhas,
      // então as duas linhas precisam ter exatamente as mesmas colunas.
      const { error: insertError } = await supabase.from('analyst_messages').insert([
        { conversation_id: conversationId, user_id: user.id, role: 'user', content: request.message, truncated: false },
        { conversation_id: conversationId, user_id: user.id, role: 'assistant', content: reply, truncated },
      ]);
      if (insertError) {
        if (created) await supabase.from('analyst_conversations').delete().eq('id', conversationId);
        return fail('DATA_ERROR', insertError.message);
      }

      send({ type: 'done', conversationId, title, truncated });
      if (!cancelled) controller.close();
    },
    // O usuário saiu da página ou cancelou: para a geração e não grava nada.
    cancel() {
      cancelled = true;
      clearTimeout(deadline);
      abort.abort();
    },
  });

  return new Response(body, {
    headers: { ...corsHeaders, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' },
  });
});
