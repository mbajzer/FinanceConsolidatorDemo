import {describe,it,expect,vi} from 'vitest';
import type {SupabaseClient} from '@supabase/supabase-js';
import type {Database} from '@/integrations/supabase/types';
import {readAllocations,readPortfolio} from '@/lib/portfolio-read';

function mockClient(rows:Record<string,unknown[]>){
  const calls:{table:string;operation:string;columns?:string;column?:string;value?:string}[]=[];
  const client={from:(table:string)=>{calls.push({table,operation:'from'});let result=rows[table]??[];const query={select:vi.fn((columns:string)=>{calls.push({table,operation:'select',columns});return query}),eq:vi.fn((column:string,value:string)=>{calls.push({table,operation:'eq',column,value});result=result.filter(row=>typeof row==='object'&&row!==null&&(row as Record<string,unknown>)[column]===value);return query}),order:vi.fn(()=>query),range:vi.fn(async(from:number,to:number)=>({data:result.slice(from,to+1),error:null}))};return query}};
  return {client:client as unknown as SupabaseClient<Database>,calls};
}
describe('Live read-only portfolio',()=>{
  it.each(['TOTAL','PF','PJ'] as const)('filters allocation reads to scope %s',async(scope)=>{
    const {client,calls}=mockClient({portfolio_allocations:[{scope,assets_count:1},{scope:'OTHER',assets_count:2}]});
    const result=await readAllocations(client,scope);
    expect(calls.filter(c=>c.operation==='eq')).toEqual([{table:'portfolio_allocations',operation:'eq',column:'scope',value:scope}]);
    expect(result).toHaveLength(1);expect(result[0]?.positions_count).toBe(1);
  });
  it('selects and preserves the existing RF indexer columns',async()=>{
    const {client,calls}=mockClient({portfolio_positions:[{asset_id:'rf-asset',accounts:[],holder_types:[],rf_indexer_code:'POS_FIXADO',rf_indexer_name:'Pós-fixado CDI/Selic'}]});
    const result=await readPortfolio(client);
    const columns=calls.find(c=>c.table==='portfolio_positions'&&c.operation==='select')?.columns?.split(',');
    expect(columns).toContain('rf_indexer_code');expect(columns).toContain('rf_indexer_name');
    expect(result.positions[0]?.rf_indexer_code).toBe('POS_FIXADO');expect(result.positions[0]?.rf_indexer_name).toBe('Pós-fixado CDI/Selic');
  });
  it('uses SELECT only on the five portfolio tables without ownership filters or mutations',async()=>{
    const {client,calls}=mockClient({});await readPortfolio(client);
    expect(calls.filter(c=>c.operation==='select').map(c=>c.table).sort()).toEqual(['portfolio_accounts','portfolio_allocations','portfolio_pending','portfolio_positions','portfolio_summary']);
    expect(calls.every(c=>['from','select','eq'].includes(c.operation))).toBe(true);
    expect(calls.filter(c=>c.table==='portfolio_allocations'&&c.operation==='eq')).toEqual([{table:'portfolio_allocations',operation:'eq',column:'scope',value:'TOTAL'}]);
  });
  it('maps real asset IDs and counts and calculates net weight from the published net total',async()=>{
    const {client}=mockClient({portfolio_summary:[{total_gross:1000,total_net:800,warnings:['Aviso']}],portfolio_positions:[{asset_id:'real-asset',accounts:['XP PF'],holder_types:['PF'],gross_value:250,net_value:200,weight_pct:25,tax_exempt:null}],portfolio_allocations:[{assets_count:4,scope:'TOTAL'}]});
    const result=await readPortfolio(client);expect(result.positions[0]?.id).toBe('real-asset');expect(result.positions[0]?.weight_pct_gross).toBe(25);expect(result.positions[0]?.weight_pct_net).toBe(25);expect(result.positions[0]?.accounts).toEqual(['XP PF']);expect(result.positions[0]?.tax_exempt).toBeNull();expect(result.allocations[0]?.positions_count).toBe(4);
  });
  it('reads beyond the 1000-row Data API limit',async()=>{
    const {client}=mockClient({portfolio_pending:Array.from({length:1001},(_,id)=>({id:String(id)}))});expect((await readPortfolio(client)).pending).toHaveLength(1001);
  });
  it('never substitutes fixtures when no published portfolio exists',async()=>{
    const {client}=mockClient({});expect(await readPortfolio(client)).toEqual({summary:null,positions:[],accounts:[],allocations:[],pending:[]});
  });
  it('surfaces query errors instead of showing fabricated balances',async()=>{
    const query={select:()=>query,order:()=>query,range:async()=>({data:null,error:{message:'Permission denied'}})};
    const client={from:()=>query} as unknown as SupabaseClient<Database>;
    await expect(readPortfolio(client)).rejects.toThrow('Permission denied');
  });
});