import {z} from 'zod';
import type {HolderType} from './goals';

// Contrato da Edge Function `simular` (docs/LOVABLE.md). Todos os números chegam como string decimal.
const decimalString=z.string().regex(/^-?\d+(?:\.\d+)?$/,'Valor decimal inválido');
const bucketRef=z.object({code:z.string(),name:z.string()});
const buyCandidateSchema=z.object({assetId:z.string(),name:z.string(),currentValue:decimalString,liquidityDays:z.number().int().nullable()});
const sellSchema=z.object({assetId:z.string(),name:z.string(),amount:decimalString,estimatedTax:decimalString.nullable(),taxBasis:z.string().nullable().optional(),notes:z.array(z.string()).default([])});
const orderSchema=z.object({
  side:z.enum(['BUY','SELL']),
  amount:decimalString,
  label:z.string(),
  virtual:z.boolean().default(false),
  buckets:z.record(bucketRef).default({}),
  rationale:z.string().default(''),
  buyCandidates:z.array(buyCandidateSchema).default([]),
  sells:z.array(sellSchema).default([]),
});
const allocationBucketSchema=z.object({
  code:z.string(),name:z.string(),
  currentValue:decimalString,afterValue:decimalString,
  currentPct:decimalString,afterPct:decimalString,targetPct:decimalString,
  bandMin:decimalString,bandMax:decimalString,
  status:z.enum(['UNDER','WITHIN','OVER']),
});
const allocationSchema=z.object({dimension:z.string(),buckets:z.array(allocationBucketSchema)});
const baseSchema=z.object({
  holderType:z.enum(['PF','PJ']),goalName:z.string(),asOfDate:z.string(),basis:z.enum(['GROSS','NET']),
  total:decimalString,totalBought:decimalString,
  orders:z.array(orderSchema),allocation:z.array(allocationSchema),warnings:z.array(z.string()).default([]),
});
export const contributionResultSchema=baseSchema.extend({kind:z.literal('CONTRIBUTION'),contribution:decimalString,unallocated:decimalString});
const blockedSchema=z.object({assetId:z.string(),name:z.string(),value:decimalString,reason:z.string()});
export const rebalanceResultSchema=baseSchema.extend({
  kind:z.literal('REBALANCE'),mode:z.enum(['BAND_ONLY','FULL']),withinBands:z.boolean(),
  totalSold:decimalString,netCashFlow:decimalString,estimatedTax:decimalString,
  blocked:z.array(blockedSchema).default([]),
});

export type SimulationBasis='GROSS'|'NET';
export type SimulationOrder=z.infer<typeof orderSchema>;
export type SimulationAllocation=z.infer<typeof allocationSchema>;
export type SimulationAllocationBucket=z.infer<typeof allocationBucketSchema>;
export type ContributionResult=z.infer<typeof contributionResultSchema>;
export type RebalanceResult=z.infer<typeof rebalanceResultSchema>;
export type RebalanceMode=RebalanceResult['mode'];
export interface ContributionRequest {holderType:HolderType;kind:'CONTRIBUTION';amount:string;basis:SimulationBasis}
export interface RebalanceRequest {holderType:HolderType;kind:'REBALANCE';mode:RebalanceMode;basis:SimulationBasis}

export type SimulationFailure=
  |{kind:'GOAL_NOT_DEFINED'}
  |{kind:'EMPTY_PORTFOLIO'}
  |{kind:'OTHER';message:string};

/** Máscara de moeda pt-BR sem passar por float: os dígitos digitados são centavos. */
export function maskCurrencyInput(raw:string):{display:string;amount:string|null}{
  const digits=raw.replace(/\D/g,'').replace(/^0+/,'').slice(0,13);
  if(digits==='')return {display:'',amount:null};
  const padded=digits.padStart(3,'0');
  const integer=padded.slice(0,-2);
  const cents=padded.slice(-2);
  return {display:`${integer.replace(/\B(?=(\d{3})+(?!\d))/g,'.')},${cents}`,amount:`${integer}.${cents}`};
}

export function contributionRequest(holderType:HolderType,amount:string|null,basis:SimulationBasis):ContributionRequest|null{
  if(amount===null||!/^\d+\.\d{2}$/.test(amount)||/^0+\.00$/.test(amount))return null;
  return {holderType,kind:'CONTRIBUTION',amount,basis};
}

export const rebalanceRequest=(holderType:HolderType,mode:RebalanceMode,basis:SimulationBasis):RebalanceRequest=>({holderType,kind:'REBALANCE',mode,basis});

/** Dentro das bandas e sem ordens: não há o que rebalancear. */
export const nothingToRebalance=(result:Pick<RebalanceResult,'withinBands'|'orders'>)=>result.withinBands&&result.orders.length===0;

export const ordersBySide=(orders:SimulationOrder[])=>({sells:orders.filter(order=>order.side==='SELL'),buys:orders.filter(order=>order.side==='BUY')});

/** Notas de venda sem liquidez diária pedem atenção (venda antecipada a mercado). */
export const isIlliquidNote=(note:string)=>note.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().startsWith('sem liquidez diaria');

export function simulationFailure(body:unknown):SimulationFailure{
  const record=body&&typeof body==='object'?body as Record<string,unknown>:{};
  if(record['error']==='GOAL_NOT_DEFINED')return {kind:'GOAL_NOT_DEFINED'};
  if(record['error']==='EMPTY_PORTFOLIO')return {kind:'EMPTY_PORTFOLIO'};
  return {kind:'OTHER',message:typeof record['message']==='string'&&record['message'].trim()!==''?record['message']:'Falha na simulação'};
}

/** Converte a string decimal da resposta só para exibir ou plotar. */
export const toNumber=(value:string|null|undefined)=>value==null?null:Number(value);

const dimensionTitles:Record<string,string>={RF_INDEXER:'Renda fixa por indexador',STRATEGY:'Estratégia'};
export const allocationTitle=(dimension:string)=>dimensionTitles[dimension]??dimension;

export const statusLabels:Record<SimulationAllocationBucket['status'],string>={UNDER:'abaixo',WITHIN:'na banda',OVER:'acima'};

export const liquidityLabel=(days:number|null)=>days==null?'—':`D+${days}`;

/** Escala comum das barras de uma dimensão: o maior entre atual, depois e banda, com folga. */
export function allocationScale(buckets:SimulationAllocationBucket[]):number{
  const max=Math.max(0,...buckets.flatMap(bucket=>[bucket.currentPct,bucket.afterPct,bucket.targetPct,bucket.bandMax].map(Number).filter(Number.isFinite)));
  return Math.min(100,Math.max(10,Math.ceil(max/10)*10));
}

export function ordersSummary(result:Pick<ContributionResult,'orders'>,formatCurrency:(value:number)=>string):string{
  return result.orders.map(order=>{
    const first=order.buyCandidates[0];
    const where=order.virtual?'sem ativo na carteira — escolha um produto':first?first.name:'—';
    return `${order.label}: ${formatCurrency(Number(order.amount))} → ${where}`;
  }).join('\n');
}
