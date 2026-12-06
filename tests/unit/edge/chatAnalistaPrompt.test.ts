import { describe, expect, it } from 'vitest';
import {
  LIMITS, SYSTEM_PROMPT, conversationTitle, historyForModel, parseChatRequest, sseEvent, type ChatTurn,
} from '../../../supabase/functions/chat-analista/prompt.js';

describe('chat-analista system prompt', () => {
  it('keeps the analyst brief and points the model to the tools instead of embedding the portfolio', () => {
    expect(SYSTEM_PROMPT).toContain('Você é um Analista Financeiro Sênior');
    expect(SYSTEM_PROMPT).toContain('Seja direto, analítico e fundamente suas recomendações em dados.');
    expect(SYSTEM_PROMPT).toContain('consulte-os com as ferramentas');
    expect(SYSTEM_PROMPT).not.toMatch(/<carteira>|INSERIR_JSON/);
  });
});

describe('chat-analista request validation', () => {
  const valid = { message: '  Como está minha renda fixa?  ' };

  it('accepts a new conversation and trims the message', () => {
    expect(parseChatRequest(valid)).toEqual({ conversationId: null, message: 'Como está minha renda fixa?' });
  });

  it('ignores a portfolio sent by an old frontend: the data comes only from the database', () => {
    expect(parseChatRequest({ ...valid, portfolio: { patrimonio_bruto: 1 } })).not.toHaveProperty('portfolio');
  });

  it('accepts an existing conversation id', () => {
    const id = '3f2b8c1e-9a4d-4c7b-8e2f-1a2b3c4d5e6f';
    expect(parseChatRequest({ ...valid, conversationId: id }).conversationId).toBe(id);
  });

  it.each([
    ['empty message', { ...valid, message: '   ' }],
    ['message too long', { ...valid, message: 'x'.repeat(LIMITS.messageChars + 1) }],
    ['conversation id that is not a uuid', { ...valid, conversationId: "1' or 1=1" }],
    ['body that is not an object', 'oi'],
  ])('rejects %s', (_label, body) => {
    expect(() => parseChatRequest(body)).toThrow();
  });
});

describe('chat-analista conversation helpers', () => {
  it('titles a conversation with the first question on one line, cut to the limit', () => {
    expect(conversationTitle('  Como está\n\na minha   carteira? ')).toBe('Como está a minha carteira?');
    const title = conversationTitle('palavra '.repeat(40));
    expect(title.length).toBeLessThanOrEqual(LIMITS.titleChars);
    expect(title.endsWith('…')).toBe(true);
  });

  const turns = (n: number): ChatTurn[] =>
    Array.from({ length: n }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content: `m${i}` }));

  it('keeps only complete user → assistant pairs, latest first, within the message limit', () => {
    const history = historyForModel(turns(40));
    expect(history).toHaveLength(LIMITS.historyMessages);
    expect(history[0]).toEqual({ role: 'user', content: 'm20' });
    expect(history.at(-1)).toEqual({ role: 'assistant', content: 'm39' });
  });

  it('skips an orphan question so the conversation still alternates', () => {
    const rows: ChatTurn[] = [
      { role: 'user', content: 'sem resposta' },
      { role: 'user', content: 'q' },
      { role: 'assistant', content: 'a' },
    ];
    expect(historyForModel(rows)).toEqual([{ role: 'user', content: 'q' }, { role: 'assistant', content: 'a' }]);
  });

  it('drops older pairs that exceed the character budget', () => {
    const rows: ChatTurn[] = [
      { role: 'user', content: 'x'.repeat(LIMITS.historyChars) },
      { role: 'assistant', content: 'velha' },
      { role: 'user', content: 'nova' },
      { role: 'assistant', content: 'resposta' },
    ];
    expect(historyForModel(rows).map((t) => t.content)).toEqual(['nova', 'resposta']);
  });
});

describe('chat-analista stream events', () => {
  it('encodes each event as one SSE data line terminated by a blank line', () => {
    const frame = sseEvent({ type: 'delta', text: 'linha 1\nlinha 2' });
    expect(frame).toBe('data: {"type":"delta","text":"linha 1\\nlinha 2"}\n\n');
    expect(frame.trimEnd().split('\n')).toHaveLength(1);
  });
});
