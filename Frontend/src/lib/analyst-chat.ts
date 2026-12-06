import {z} from 'zod';

// Contrato com a Edge Function `chat-analista` (supabase/functions/chat-analista). O navegador manda só a
// pergunta: o servidor confere os mesmos limites, lê o histórico gravado, consulta a carteira no banco
// (pelas ferramentas do modelo) e grava cada pergunta e resposta.
export const CHAT_LIMITS={messageChars:4000} as const;

export type ChatRole='user'|'assistant';
export interface ChatMessage {role:ChatRole;content:string;truncated?:boolean}
export interface ConversationSummary {id:string;title:string;updated_at:string}

export const chatMessageSchema=z.string().trim().min(1,'Escreva uma mensagem').max(CHAT_LIMITS.messageChars,`Use no máximo ${CHAT_LIMITS.messageChars} caracteres`);

export interface ChatRequest {conversationId:string|null;message:string}
export function chatRequest(conversationId:string|null,message:string):ChatRequest|null{
  const parsed=chatMessageSchema.safeParse(message);
  return parsed.success?{conversationId,message:parsed.data}:null;
}

/** Mensagens gravadas vêm do banco com role texto; só user/assistant viram conversa. */
export function toChatMessages(rows:Array<{role:string;content:string;truncated:boolean}>):ChatMessage[]{
  return rows.flatMap(row=>row.role==='user'||row.role==='assistant'?[{role:row.role,content:row.content,truncated:row.truncated}]:[]);
}

export function conversationDate(value:string,now=new Date()):string{
  const date=new Date(value);
  const sameDay=date.toDateString()===now.toDateString();
  return sameDay?date.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'}):date.toLocaleDateString('pt-BR');
}

export interface ChatReply {conversationId:string;title:string;reply:string;truncated:boolean}

/** Eventos do stream da Edge Function (ChatStreamEvent em supabase/functions/chat-analista/prompt.ts). */
export const chatStreamEventSchema=z.discriminatedUnion('type',[
  z.object({type:z.literal('delta'),text:z.string()}),
  z.object({type:z.literal('status'),text:z.string()}),
  z.object({type:z.literal('done'),conversationId:z.string().uuid(),title:z.string().min(1),truncated:z.boolean().default(false)}),
  z.object({type:z.literal('error'),error:z.string(),message:z.string()}),
]);
export type ChatStreamEvent=z.infer<typeof chatStreamEventSchema>;

/**
 * Lê text/event-stream em pedaços arbitrários: guarda o evento incompleto até o próximo pedaço e devolve
 * os eventos completos (linhas `data:` JSON). Eventos que não seguem o contrato são ignorados.
 */
export function createChatStreamParser(){
  let buffer='';
  return (chunk:string):ChatStreamEvent[]=>{
    buffer+=chunk.replace(/\r\n?/g,'\n');
    const frames=buffer.split('\n\n');
    buffer=frames.pop()??'';
    return frames.flatMap(frame=>{
      const data=frame.split('\n').filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');
      if(!data)return [];
      try{const parsed=chatStreamEventSchema.safeParse(JSON.parse(data));return parsed.success?[parsed.data]:[]}catch{return []}
    });
  };
}

const errorMessages:Record<string,string>={
  UNAUTHENTICATED:'Sua sessão expirou. Entre novamente para conversar com o analista.',
  RATE_LIMITED:'Muitas perguntas em sequência. Aguarde alguns instantes e tente de novo.',
  REFUSED:'O analista não pôde responder a esta pergunta. Tente reformulá-la.',
  NOT_CONFIGURED:'O analista ainda não está configurado no servidor.',
  CONVERSATION_NOT_FOUND:'Esta conversa não existe mais. Comece uma nova.',
  TIMEOUT:'O analista demorou demais para responder. Tente uma pergunta mais específica.',
};
export function chatErrorMessage(body:unknown):string{
  const record=body&&typeof body==='object'?body as Record<string,unknown>:{};
  const code=typeof record['error']==='string'?record['error']:'';
  if(errorMessages[code])return errorMessages[code];
  return typeof record['message']==='string'&&record['message'].trim()!==''?record['message']:'Não foi possível falar com o analista agora.';
}
