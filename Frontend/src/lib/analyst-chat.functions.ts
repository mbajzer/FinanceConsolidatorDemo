import {createServerFn} from '@tanstack/react-start';
import {z} from 'zod';
import {requireSupabaseAuth} from '@/integrations/supabase/auth-middleware';
import {toChatMessages,type ChatMessage,type ConversationSummary} from './analyst-chat';

// Conversas do Analista IA. A gravação é feita só pela Edge Function chat-analista; aqui o frontend lista,
// lê e apaga, sempre com o cliente do usuário (o RLS garante que cada um vê apenas as próprias conversas).

async function readPages<T>(fetchPage:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:{message:string}|null}>):Promise<T[]>{
  const rows:T[]=[];
  for(let from=0;;from+=1000){const result=await fetchPage(from,from+999);if(result.error)throw new Error(result.error.message);const page=result.data??[];rows.push(...page);if(page.length<1000)return rows;}
}

const conversationIdSchema=z.string().uuid();

export const listAnalystConversations=createServerFn({method:'GET'})
  .middleware([requireSupabaseAuth])
  .handler(async({context}):Promise<ConversationSummary[]>=>readPages((from,to)=>context.supabase.from('analyst_conversations').select('id,title,updated_at').order('updated_at',{ascending:false}).order('id').range(from,to)));

export const getAnalystMessages=createServerFn({method:'GET'})
  .middleware([requireSupabaseAuth])
  .inputValidator((input:unknown)=>conversationIdSchema.parse(input))
  .handler(async({data,context}):Promise<ChatMessage[]>=>toChatMessages(await readPages((from,to)=>context.supabase.from('analyst_messages').select('role,content,truncated').eq('conversation_id',data).order('id').range(from,to))));

export const deleteAnalystConversation=createServerFn({method:'POST'})
  .middleware([requireSupabaseAuth])
  .inputValidator((input:unknown)=>conversationIdSchema.parse(input))
  .handler(async({data,context})=>{
    const {error}=await context.supabase.from('analyst_conversations').delete().eq('id',data);
    if(error)throw new Error(error.message);
    return {ok:true};
  });
