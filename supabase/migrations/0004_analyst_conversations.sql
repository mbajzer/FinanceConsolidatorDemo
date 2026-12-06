-- Histórico do Analista IA (Edge Function chat-analista). Só existe no Supabase: o PGlite local não tem chat.
-- Cada conversa pertence a um usuário; as mensagens são só de inclusão (sem UPDATE/DELETE pela API) e
-- somem junto com a conversa.

CREATE TABLE public.analyst_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.users (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX analyst_conversations_user_updated_idx ON public.analyst_conversations (user_id, updated_at DESC, id);

CREATE TABLE public.analyst_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES public.analyst_conversations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.users (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 200000),
  truncated boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- A ordem da conversa é o id (pergunta e resposta entram juntas, numa só instrução).
CREATE INDEX analyst_messages_conversation_idx ON public.analyst_messages (conversation_id, id);
CREATE INDEX analyst_messages_user_idx ON public.analyst_messages (user_id);

-- Nova mensagem sobe a conversa para o topo da lista.
CREATE FUNCTION public.touch_analyst_conversation() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE public.analyst_conversations SET updated_at = now() WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.touch_analyst_conversation() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER analyst_messages_touch_conversation
AFTER INSERT ON public.analyst_messages
FOR EACH ROW EXECUTE FUNCTION public.touch_analyst_conversation();

ALTER TABLE public.analyst_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analyst_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY analyst_conversations_own ON public.analyst_conversations FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));

CREATE POLICY analyst_messages_read_own ON public.analyst_messages FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
CREATE POLICY analyst_messages_insert_own ON public.analyst_messages FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.analyst_conversations c WHERE c.id = conversation_id AND c.user_id = (SELECT auth.uid()))
  );
