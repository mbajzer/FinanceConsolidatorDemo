import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database, Json} from '@/integrations/supabase/types';
import type {Summary, Allocation, Position, Account, Pending} from './portfolio';

export interface PortfolioData {summary:Summary|null; allocations:Allocation[]; positions:Position[]; accounts:Account[]; pending:Pending[]}
export type AllocationScope='TOTAL'|'PF'|'PJ';
const pageSize=1000;
async function readAll<T>(fetchPage:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:{message:string}|null}>):Promise<T[]>{
  const rows:T[]=[];
  for(let from=0;;from+=pageSize){const result=await fetchPage(from,from+pageSize-1);if(result.error)throw new Error(result.error.message);const page=result.data??[];rows.push(...page);if(page.length<pageSize)return rows;}
}
export function jsonStrings(value:Json):string[]{return Array.isArray(value)?value.flatMap(item=>typeof item==='string'?[item]:item&&typeof item==='object'&&!Array.isArray(item)?[item['message'],item['label'],item['name']].filter((v):v is string=>typeof v==='string').slice(0,1):[]):[];}
export async function readAllocations(client:SupabaseClient<Database>,scope:AllocationScope):Promise<Allocation[]>{
  const rows=await readAll((from,to)=>client.from('portfolio_allocations').select('dimension,bucket_code,bucket_name,gross_value,net_value,weight_pct_gross,weight_pct_net,assets_count,sort_order').eq('scope',scope).order('dimension').order('bucket_code').range(from,to));
  return rows.map(r=>({...r,positions_count:r.assets_count}));
}
export async function readPortfolio(client:SupabaseClient<Database>):Promise<PortfolioData>{
  const [summaryRows,allocationRows,positionRows,accountRows,pendingRows]=await Promise.all([
    readAll((from,to)=>client.from('portfolio_summary').select('as_of_date,total_gross,total_net,cash,positions_count,accounts_count,pending_count,warnings,published_at').order('as_of_date',{ascending:false}).order('published_at',{ascending:false}).range(from,to)),
    readAllocations(client,'TOTAL'),
    readAll((from,to)=>client.from('portfolio_positions').select('asset_id,name,ticker,asset_type,accounts,holder_types,quantity,cost_basis,gross_value,net_value,weight_pct,issuer,indexer,rate_type,rate,maturity_date,tax_exempt,liquidity_days,asset_class_code,asset_class_name,strategy_code,strategy_name,geography_code,geography_name,liquidity_code,liquidity_name,currency_code,currency_name,rf_indexer_code,rf_indexer_name').order('asset_id').range(from,to)),
    readAll((from,to)=>client.from('portfolio_accounts').select('account_id,label,institution,holder_type,as_of_date,gross_value,lag_days').order('account_id').range(from,to)),
    readAll((from,to)=>client.from('portfolio_pending').select('id,asset_label,gross_value,kind,dimension,suggestion,confidence,source').order('id').range(from,to)),
  ]);
  const latest=summaryRows[0];
  const summary=latest?{...latest,warnings:jsonStrings(latest.warnings)}:null;
  return {summary,allocations:allocationRows,accounts:accountRows,pending:pendingRows,positions:positionRows.map(({asset_id,weight_pct,...r})=>({...r,id:asset_id,accounts:jsonStrings(r.accounts),holder_types:jsonStrings(r.holder_types),weight_pct_gross:weight_pct,weight_pct_net:summary&&summary.total_net>0?r.net_value/summary.total_net*100:0}))};
}