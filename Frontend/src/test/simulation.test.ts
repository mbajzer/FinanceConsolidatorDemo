import {describe,expect,it} from 'vitest';
import {allocationScale,allocationTitle,contributionRequest,contributionResultSchema,isIlliquidNote,liquidityLabel,maskCurrencyInput,nothingToRebalance,ordersBySide,ordersSummary,rebalanceRequest,rebalanceResultSchema,simulationFailure,statusLabels} from '@/lib/simulation';
import {holderSearch} from '@/lib/goals';

const bucket={code:'POS_FIXADO',name:'Pós-fixado',currentValue:'1000.00',afterValue:'1500.00',currentPct:'22.0123',afterPct:'29.9',targetPct:'30',bandMin:'25',bandMax:'35',status:'UNDER' as const};
const response={
  kind:'CONTRIBUTION',holderType:'PF',goalName:'Objetivo PF',asOfDate:'2026-09-30',basis:'GROSS',
  total:'105000.00',totalBought:'4800.00',contribution:'5000.00',unallocated:'200.00',
  orders:[
    {side:'BUY',amount:'3000.00',label:'Pós-fixado · Liquidez',virtual:false,buckets:{RF_INDEXER:{code:'POS_FIXADO',name:'Pós-fixado'}},rationale:'Pós-fixado: 22,0% → alvo 30,0%',buyCandidates:[{assetId:'a',name:'CDB Banco X',currentValue:'20000.00',liquidityDays:1},{assetId:'b',name:'LCI Y',currentValue:'5000.00',liquidityDays:null}],sells:[]},
    {side:'BUY',amount:'1800.00',label:'Inflação · Longo prazo',virtual:true,buckets:{},rationale:'',buyCandidates:[],sells:[]},
  ],
  allocation:[{dimension:'RF_INDEXER',buckets:[bucket]}],
  blocked:[],warnings:['Conta XP defasada'],
};

describe('Simular aporte rules',()=>{
  it('masks typed digits as pt-BR cents without floats',()=>{
    expect(maskCurrencyInput('500000')).toEqual({display:'5.000,00',amount:'5000.00'});
    expect(maskCurrencyInput('R$ 1.234.567,89')).toEqual({display:'1.234.567,89',amount:'1234567.89'});
    expect(maskCurrencyInput('7')).toEqual({display:'0,07',amount:'0.07'});
    expect(maskCurrencyInput('abc')).toEqual({display:'',amount:null});
  });
  it('builds the CONTRIBUTION body only for a positive amount',()=>{
    expect(contributionRequest('PJ','5000.00','NET')).toEqual({holderType:'PJ',kind:'CONTRIBUTION',amount:'5000.00',basis:'NET'});
    expect(contributionRequest('PF','0.00','GROSS')).toBeNull();
    expect(contributionRequest('PF',null,'GROSS')).toBeNull();
    expect(contributionRequest('PF','12,50','GROSS')).toBeNull();
  });
  it('maps the edge error codes',()=>{
    expect(simulationFailure({error:'GOAL_NOT_DEFINED',message:'x'})).toEqual({kind:'GOAL_NOT_DEFINED'});
    expect(simulationFailure({error:'EMPTY_PORTFOLIO'})).toEqual({kind:'EMPTY_PORTFOLIO'});
    expect(simulationFailure({error:'INVALID_REQUEST',message:'Valor de aporte inválido'})).toEqual({kind:'OTHER',message:'Valor de aporte inválido'});
    expect(simulationFailure(null)).toEqual({kind:'OTHER',message:'Falha na simulação'});
  });
  it('accepts the documented response and keeps decimals as strings',()=>{
    const parsed=contributionResultSchema.parse(response);
    expect(parsed.total).toBe('105000.00');
    expect(parsed.allocation[0]?.buckets[0]?.currentPct).toBe('22.0123');
  });
  it('rejects numeric values where the contract promises decimal strings',()=>expect(contributionResultSchema.safeParse({...response,total:105000}).success).toBe(false));
  it('labels dimensions, statuses and liquidity',()=>{
    expect(allocationTitle('RF_INDEXER')).toBe('Renda fixa por indexador');
    expect(allocationTitle('STRATEGY')).toBe('Estratégia');
    expect(allocationTitle('GEOGRAPHY')).toBe('GEOGRAPHY');
    expect(statusLabels).toEqual({UNDER:'abaixo',WITHIN:'na banda',OVER:'acima'});
    expect(liquidityLabel(30)).toBe('D+30');
    expect(liquidityLabel(null)).toBe('—');
  });
  it('scales bars to the largest value rounded up to 10, capped at 100',()=>{
    expect(allocationScale([bucket])).toBe(40);
    expect(allocationScale([{...bucket,bandMax:'100'}])).toBe(100);
    expect(allocationScale([{...bucket,currentPct:'1',afterPct:'2',targetPct:'3',bandMax:'4'}])).toBe(10);
  });
  it('summarizes orders with label, amount and first candidate',()=>{
    const text=ordersSummary(contributionResultSchema.parse(response),value=>`R$ ${value}`);
    expect(text).toBe('Pós-fixado · Liquidez: R$ 3000 → CDB Banco X\nInflação · Longo prazo: R$ 1800 → sem ativo na carteira — escolha um produto');
  });
  it('reads ?carteira= only for PF or PJ',()=>{
    expect(holderSearch({carteira:'PJ'})).toEqual({carteira:'PJ'});
    expect(holderSearch({carteira:'XX'})).toEqual({});
  });
});

const sellOrder={side:'SELL',amount:'2000.00',label:'Prefixado · Longo prazo',virtual:false,buckets:{},rationale:'Prefixado: 40,0% → alvo 30,0%',buyCandidates:[],sells:[{assetId:'c',name:'CDB Pré',amount:'2000.00',estimatedTax:null,taxBasis:'tabela regressiva: 15% (acima de 720 dias)',notes:['sem liquidez diária: venda antecipada a mercado (vence em 2028-01-01)','venda total da posição']}]};
const rebalance={...response,kind:'REBALANCE',mode:'BAND_ONLY',withinBands:false,totalSold:'2000.00',totalBought:'2000.00',netCashFlow:'0.00',estimatedTax:'0.00',orders:[sellOrder,response.orders[0]],blocked:[{assetId:'p',name:'Previdência FMP',value:'30000.00',reason:'tipo PENSION travado para venda'}]};

describe('Simular rebalanceamento rules',()=>{
  it('builds the REBALANCE body',()=>expect(rebalanceRequest('PJ','FULL','NET')).toEqual({holderType:'PJ',kind:'REBALANCE',mode:'FULL',basis:'NET'}));
  it('accepts the documented response, including null estimatedTax per sale and blocked positions',()=>{
    const parsed=rebalanceResultSchema.parse(rebalance);
    expect(parsed.orders[0]?.sells[0]?.estimatedTax).toBeNull();
    expect(parsed.blocked).toHaveLength(1);
  });
  it('splits sells before buys keeping the received order',()=>{
    const {sells,buys}=ordersBySide(rebalanceResultSchema.parse(rebalance).orders);
    expect(sells.map(order=>order.label)).toEqual(['Prefixado · Longo prazo']);
    expect(buys.map(order=>order.label)).toEqual(['Pós-fixado · Liquidez']);
  });
  it('detects nothing to do only when within bands with no orders',()=>{
    expect(nothingToRebalance({withinBands:true,orders:[]})).toBe(true);
    expect(nothingToRebalance({withinBands:true,orders:rebalanceResultSchema.parse(rebalance).orders})).toBe(false);
    expect(nothingToRebalance({withinBands:false,orders:[]})).toBe(false);
  });
  it('flags notes without daily liquidity in amber, ignoring accents and case',()=>{
    expect(isIlliquidNote('sem liquidez diária: venda antecipada a mercado')).toBe(true);
    expect(isIlliquidNote('Sem liquidez diaria')).toBe(true);
    expect(isIlliquidNote('resgate em D+30')).toBe(false);
  });
});
