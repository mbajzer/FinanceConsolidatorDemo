import {describe,expect,it} from 'vitest';
import {CHAT_LIMITS,chatErrorMessage,chatRequest,createChatStreamParser,conversationDate,toChatMessages} from '@/lib/analyst-chat';

describe('Analista IA requests',()=>{
  const id='3f2b8c1e-9a4d-4c7b-8e2f-1a2b3c4d5e6f';
  it('rejects empty or oversized messages and carries the conversation id',()=>{
    expect(chatRequest(null,'   ')).toBeNull();
    expect(chatRequest(null,'x'.repeat(CHAT_LIMITS.messageChars+1))).toBeNull();
    expect(chatRequest(null,' Oi ')).toMatchObject({conversationId:null,message:'Oi'});
    expect(chatRequest(id,'Oi')?.conversationId).toBe(id);
  });
  it('sends only the question: no portfolio data leaves the browser',()=>{
    expect(chatRequest(id,'Oi')).toEqual({conversationId:id,message:'Oi'});
  });
  it('parses the status the analyst reports while querying the portfolio',()=>{
    expect(createChatStreamParser()('data: {"type":"status","text":"Consultando suas posições…"}\n\n')).toEqual([{type:'status',text:'Consultando suas posições…'}]);
  });
  it('parses the streamed reply across arbitrary chunk boundaries',()=>{
    const parse=createChatStreamParser();
    const stream='data: {"type":"delta","text":"Olá"}\n\ndata: {"type":"delta","text":", tudo\\nbem"}\r\n\r\ndata: {"type":"done","conversationId":"'+id+'","title":"Oi","truncated":false}\n\n';
    const events=[stream.slice(0,10),stream.slice(10,41),stream.slice(41,80),stream.slice(80)].flatMap(chunk=>parse(chunk));
    expect(events).toEqual([{type:'delta',text:'Olá'},{type:'delta',text:', tudo\nbem'},{type:'done',conversationId:id,title:'Oi',truncated:false}]);
  });
  it('ignores stream events outside the contract and keeps error events',()=>{
    const parse=createChatStreamParser();
    expect(parse('data: {"type":"done","title":"sem id"}\n\ndata: nao-json\n\n: comentario\n\n')).toEqual([]);
    expect(parse('data: {"type":"error","error":"REFUSED","message":"x"}\n\n')).toEqual([{type:'error',error:'REFUSED',message:'x'}]);
  });
  it('keeps only user and assistant rows from the database',()=>{
    expect(toChatMessages([{role:'user',content:'q',truncated:false},{role:'system',content:'x',truncated:false},{role:'assistant',content:'a',truncated:true}])).toEqual([{role:'user',content:'q',truncated:false},{role:'assistant',content:'a',truncated:true}]);
  });
  it('shows the time for today and the date for older conversations',()=>{
    const now=new Date('2026-10-16T15:00:00');
    expect(conversationDate('2026-10-16T09:05:00',now)).toBe('09:05');
    expect(conversationDate('2026-10-01T09:05:00',now)).toBe('01/10/2026');
  });
  it('maps edge error codes to friendly messages',()=>{
    expect(chatErrorMessage({error:'NOT_CONFIGURED'})).toBe('O analista ainda não está configurado no servidor.');
    expect(chatErrorMessage({error:'CONVERSATION_NOT_FOUND'})).toBe('Esta conversa não existe mais. Comece uma nova.');
    expect(chatErrorMessage({error:'INVALID_REQUEST',message:'Mensagem vazia'})).toBe('Mensagem vazia');
    expect(chatErrorMessage(null)).toBe('Não foi possível falar com o analista agora.');
  });
});
