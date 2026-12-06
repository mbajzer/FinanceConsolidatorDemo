// Edge Function `simular` (Deno): simulação de aporte e rebalanceamento para o frontend.
//
// POST { holderType: "PF"|"PJ", kind: "CONTRIBUTION"|"REBALANCE", amount?, mode?: "BAND_ONLY"|"FULL", basis?: "GROSS"|"NET" }
//
// Roda com o JWT do usuário (RLS): lê tudo por get_simulation_input e executa o MESMO motor do
// backend, empacotado em ./engine.js (gerado por `npm run build:edge` a partir de
// src/interfaces/edge/simulate.ts — não editar engine.js à mão). Não grava nada.
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { SimulationError, simulate } from './engine.js';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'METHOD_NOT_ALLOWED', message: 'Use POST' }, 405);

  const authorization = req.headers.get('Authorization');
  if (!authorization) return json({ error: 'UNAUTHENTICATED', message: 'Faça login para simular' }, 401);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'INVALID_REQUEST', message: 'Corpo JSON inválido' }, 400);
  }

  const holderType = String(body.holderType ?? '').toUpperCase();
  if (holderType !== 'PF' && holderType !== 'PJ') {
    return json({ error: 'INVALID_REQUEST', message: 'holderType deve ser PF ou PJ' }, 400);
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  // A chave pública (anon) passa pelo gateway, mas não é um usuário: exige login de verdade.
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return json({ error: 'UNAUTHENTICATED', message: 'Faça login para simular' }, 401);

  const { data, error } = await supabase.rpc('get_simulation_input', { p_holder_type: holderType });
  if (error) return json({ error: 'DATA_ERROR', message: error.message }, 500);

  try {
    return json(simulate(data, { ...(body as object), holderType } as Parameters<typeof simulate>[1]));
  } catch (err) {
    if (err instanceof SimulationError) {
      const status = err.code === 'INVALID_REQUEST' ? 400 : 422;
      return json({ error: err.code, message: err.message }, status);
    }
    console.error(err);
    return json({ error: 'INTERNAL', message: 'Erro inesperado na simulação' }, 500);
  }
});
