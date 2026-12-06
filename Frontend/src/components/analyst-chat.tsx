import {useEffect,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useServerFn} from '@tanstack/react-start';
import {Bot,Info,MessageSquare,Plus,SendHorizontal,Trash2,User} from 'lucide-react';
import {toast} from 'sonner';
import {Button} from '@/components/ui/button';
import {Card,CardContent,CardDescription,CardFooter,CardHeader,CardTitle} from '@/components/ui/card';
import {Input} from '@/components/ui/input';
import {ScrollArea} from '@/components/ui/scroll-area';
import {usePortfolio} from '@/components/portfolio-data';
import {CHAT_LIMITS,chatRequest,conversationDate,type ChatMessage} from '@/lib/analyst-chat';
import {deleteAnalystConversation,getAnalystMessages,listAnalystConversations} from '@/lib/analyst-chat.functions';
import {askAnalyst} from '@/lib/analyst-chat.invoke';

const starters=['Como está a diversificação da minha carteira?','Minha renda fixa está bem distribuída entre pós, pré e inflação?','Onde eu poderia ganhar eficiência tributária?'];

/** activeId nulo = conversa nova (ainda não gravada). A conversa aberta fica na URL. */
export function AnalystChat({activeId,onActiveChange}:{activeId:string|null;onActiveChange:(id:string|null)=>void}){
  const {user,data}=usePortfolio();
  const queryClient=useQueryClient();
  const fetchConversations=useServerFn(listAnalystConversations);
  const fetchMessages=useServerFn(getAnalystMessages);
  const removeConversation=useServerFn(deleteAnalystConversation);
  const conversationsKey=['analyst-conversations',user?.id] as const;
  const messagesKey=(id:string)=>['analyst-messages',user?.id,id] as const;
  const conversations=useQuery({queryKey:conversationsKey,queryFn:()=>fetchConversations(),enabled:!!user,retry:false,refetchOnWindowFocus:false});
  const messagesQuery=useQuery({queryKey:messagesKey(activeId??''),queryFn:()=>fetchMessages({data:activeId??''}),enabled:!!user&&!!activeId,retry:false,refetchOnWindowFocus:false});
  const [draft,setDraft]=useState('');
  const [pendingQuestion,setPendingQuestion]=useState<string|null>(null);
  // Resposta chegando em stream; só vira mensagem da conversa quando a Edge Function confirma a gravação.
  const [streamingReply,setStreamingReply]=useState('');
  // O que o analista está consultando na carteira antes de começar a escrever.
  const [status,setStatus]=useState('');
  const abortRef=useRef<AbortController|null>(null);
  const [error,setError]=useState('');
  const endRef=useRef<HTMLDivElement>(null);
  const messages:ChatMessage[]=activeId?messagesQuery.data??[]:[];
  const shown=pendingQuestion?[...messages,{role:'user' as const,content:pendingQuestion}]:messages;
  useEffect(()=>{setError('')},[activeId,user?.id]);
  useEffect(()=>{endRef.current?.scrollIntoView({block:'end'})},[shown.length,pendingQuestion,streamingReply]);
  useEffect(()=>()=>abortRef.current?.abort(),[]);
  const hasPortfolio=data.summary!==null;
  const pending=pendingQuestion!==null;
  const activeTitle=conversations.data?.find(conversation=>conversation.id===activeId)?.title;

  const send=async(text:string)=>{
    const request=chatRequest(activeId,text);
    if(!request||pending||!hasPortfolio)return;
    setPendingQuestion(request.message);setStreamingReply('');setStatus('');setDraft('');setError('');
    const abort=new AbortController();abortRef.current=abort;
    try{
      const outcome=await askAnalyst(request,{onText:setStreamingReply,onStatus:setStatus,signal:abort.signal});
      if(abort.signal.aborted)return;
      if(!outcome.ok){
        setDraft(request.message);setError(outcome.message);
        if(outcome.code==='CONVERSATION_NOT_FOUND'){onActiveChange(null);void conversations.refetch()}
        return;
      }
      const {conversationId,reply,truncated}=outcome.reply;
      // A Edge Function já gravou a troca; o cache local só a acompanha, sem buscar tudo de novo.
      queryClient.setQueryData<ChatMessage[]>(messagesKey(conversationId),old=>[...(old??[]),{role:'user',content:request.message},{role:'assistant',content:reply,truncated}]);
      if(conversationId!==activeId)onActiveChange(conversationId);
      void queryClient.invalidateQueries({queryKey:conversationsKey});
    }catch{if(!abort.signal.aborted){setDraft(request.message);setError('Não foi possível falar com o analista agora.')}}
    finally{if(abortRef.current===abort)abortRef.current=null;setPendingQuestion(null);setStreamingReply('');setStatus('')}
  };
  const remove=async(id:string,title:string)=>{
    if(!window.confirm(`Apagar a conversa "${title}"? Isso não pode ser desfeito.`))return;
    try{
      await removeConversation({data:id});
      queryClient.removeQueries({queryKey:messagesKey(id)});
      if(id===activeId)onActiveChange(null);
      await queryClient.invalidateQueries({queryKey:conversationsKey});
      toast.success('Conversa apagada');
    }catch{toast.error('Não foi possível apagar a conversa')}
  };

  return <div className="analyst-layout">
    <aside className="analyst-sidebar" aria-label="Conversas">
      <Button className="w-full" variant={activeId===null?'default':'outline'} disabled={pending} onClick={()=>onActiveChange(null)}><Plus/>Nova conversa</Button>
      <ScrollArea className="analyst-conversations">
        {conversations.isPending&&<p className="px-1 py-3 text-xs text-muted-foreground">Carregando conversas…</p>}
        {conversations.error&&<p role="alert" className="px-1 py-3 text-xs text-destructive">Não foi possível carregar as conversas. <button type="button" className="underline" onClick={()=>void conversations.refetch()}>Tentar de novo</button></p>}
        {conversations.data?.length===0&&<p className="px-1 py-3 text-xs text-muted-foreground">Suas conversas aparecem aqui.</p>}
        <ul className="space-y-1">{conversations.data?.map(conversation=><li key={conversation.id} className={`analyst-conversation ${conversation.id===activeId?'active':''}`}>
          <button type="button" disabled={pending} onClick={()=>onActiveChange(conversation.id)} aria-current={conversation.id===activeId?'true':undefined}><MessageSquare size={14} className="shrink-0"/><span className="min-w-0 flex-1"><span className="block truncate">{conversation.title}</span><small>{conversationDate(conversation.updated_at)}</small></span></button>
          <Button type="button" variant="ghost" size="icon" disabled={pending} aria-label={`Apagar conversa ${conversation.title}`} onClick={()=>void remove(conversation.id,conversation.title)}><Trash2/></Button>
        </li>)}</ul>
      </ScrollArea>
    </aside>
    <Card className="analyst-chat">
      <CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Bot className="shrink-0 text-primary"/><span className="truncate">{activeTitle??'Analista financeiro'}</span></CardTitle><CardDescription className="mt-1.5">Responde com base na posição consolidada{data.summary?.as_of_date?` de ${new Date(`${data.summary.as_of_date.slice(0,10)}T12:00:00`).toLocaleDateString('pt-BR')}`:''}, que o analista consulta conforme a pergunta. As conversas ficam salvas na sua conta.</CardDescription></CardHeader>
      <CardContent className="p-0">
        <ScrollArea className="analyst-chat-scroll">
          <div className="space-y-4 px-6 py-4" aria-live="polite">
            {!hasPortfolio&&<p className="py-10 text-center text-sm text-muted-foreground">Sua carteira ainda não foi importada. O analista precisa da posição consolidada para responder.</p>}
            {activeId&&messagesQuery.isPending&&<p role="status" className="py-10 text-center text-sm text-muted-foreground">Carregando conversa…</p>}
            {activeId&&messagesQuery.error&&<p role="alert" className="py-10 text-center text-sm text-destructive">Não foi possível abrir esta conversa.</p>}
            {hasPortfolio&&!activeId&&shown.length===0&&<div className="py-6"><p className="text-sm text-muted-foreground">Pergunte sobre alocação, renda fixa, liquidez ou eficiência tributária da sua carteira.</p><div className="mt-4 flex flex-wrap gap-2">{starters.map(starter=><Button key={starter} variant="outline" size="sm" className="h-auto whitespace-normal text-left" onClick={()=>void send(starter)}>{starter}</Button>)}</div></div>}
            {shown.map((message,index)=><div key={index} className={`analyst-message ${message.role}`}><span className="analyst-avatar" aria-hidden>{message.role==='user'?<User size={14}/>:<Bot size={14}/>}</span><div><span className="sr-only">{message.role==='user'?'Você':'Analista'}: </span><p>{message.content}</p>{message.truncated&&<p className="mt-2 text-[11px] opacity-70">[resposta interrompida por tamanho]</p>}</div></div>)}
            {pending&&(streamingReply
              ?<div className="analyst-message assistant" aria-busy="true"><span className="analyst-avatar" aria-hidden><Bot size={14}/></span><div><span className="sr-only">Analista: </span><p className="analyst-streaming">{streamingReply}</p></div></div>
              :<div className="analyst-message assistant" role="status"><span className="analyst-avatar" aria-hidden><Bot size={14}/></span><div><p className="analyst-typing animate-pulse">{status||'Analisando sua pergunta…'}</p></div></div>)}
            <div ref={endRef}/>
          </div>
        </ScrollArea>
      </CardContent>
      <CardFooter className="flex-col items-stretch gap-3 border-t border-border pt-4">
        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
        <form className="flex gap-2" onSubmit={event=>{event.preventDefault();void send(draft)}}><Input aria-label="Mensagem para o analista" placeholder={hasPortfolio?'Pergunte ao analista…':'Importe sua carteira para conversar'} value={draft} maxLength={CHAT_LIMITS.messageChars} disabled={pending||!hasPortfolio} onChange={event=>setDraft(event.target.value)}/><Button type="submit" disabled={pending||!hasPortfolio||draft.trim()===''} aria-label="Enviar"><SendHorizontal/></Button></form>
        <p className="flex items-start gap-2 text-[11px] text-muted-foreground"><Info size={13} className="mt-0.5 shrink-0"/>Respostas geradas por IA a partir dos seus dados; podem conter erros. Não substituem um profissional certificado. O provedor do modelo não usa os dados para treinamento.</p>
      </CardFooter>
    </Card>
  </div>;
}
