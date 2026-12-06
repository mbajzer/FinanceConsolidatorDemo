import {supabase} from '@/integrations/supabase/client';
import {chatErrorMessage,createChatStreamParser,type ChatReply,type ChatRequest} from './analyst-chat';

export type ChatOutcome={ok:true;reply:ChatReply}|{ok:false;message:string;code:string|null};

const failure=(body:unknown):ChatOutcome=>{
  const code=body&&typeof body==='object'&&typeof (body as {error?:unknown}).error==='string'?(body as {error:string}).error:null;
  return {ok:false,message:chatErrorMessage(body),code};
};

// POST /functions/v1/chat-analista com o JWT da sessão; a chave do modelo fica só na Edge Function,
// que também grava a pergunta e a resposta na conversa. A resposta vem em stream (text/event-stream):
// onText recebe o texto acumulado a cada trecho; onStatus, o que o analista está consultando na carteira.
// Usa fetch direto porque functions.invoke lê o corpo inteiro.
export async function askAnalyst(request:ChatRequest,{onText,onStatus,signal}:{onText:(text:string)=>void;onStatus:(status:string)=>void;signal?:AbortSignal}):Promise<ChatOutcome>{
  const {data:{session}}=await supabase.auth.getSession();
  if(!session)return failure({error:'UNAUTHENTICATED'});
  const response=await fetch(`${import.meta.env['VITE_SUPABASE_URL']}/functions/v1/chat-analista`,{
    method:'POST',
    headers:{'Content-Type':'application/json',Accept:'text/event-stream',Authorization:`Bearer ${session.access_token}`,apikey:import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY']},
    body:JSON.stringify(request),
    ...(signal?{signal}:{}),
  });
  // Erros antes do modelo começar a responder chegam como JSON com o status HTTP.
  if(!response.ok||!response.body)return failure(await response.json().catch(()=>null));

  const parse=createChatStreamParser();
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  let text='';
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    for(const event of parse(value)){
      if(event.type==='delta'){text+=event.text;onText(text)}
      else if(event.type==='status')onStatus(event.text);
      else if(event.type==='error')return failure(event);
      else return {ok:true,reply:{conversationId:event.conversationId,title:event.title,reply:text.trim(),truncated:event.truncated}};
    }
  }
  // O stream terminou sem `done`: a troca não foi gravada.
  return failure({error:'UPSTREAM',message:'A resposta do analista foi interrompida. Tente de novo.'});
}
