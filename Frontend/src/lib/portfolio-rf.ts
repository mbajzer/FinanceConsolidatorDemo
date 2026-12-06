import {pendingName, sortAllocations, valueFor, type Allocation, type Mode, type Position} from './portfolio';

export const rfBucketLabel = (row:Allocation) => ({POS_FIXADO:'Pós-fixado CDI/Selic', PREFIXADO:'Prefixado', INFLACAO:'Inflação (IPCA/IGP-M)', MULTI_INDEXADOR:'Multi-indexador (RF diversificada)', FORA_RF:'Fora da renda fixa local'} as Record<string,string>)[row.bucket_code] ?? row.bucket_name;
export const rfIndexerLabel = (p:Pick<Position,'rf_indexer_code'|'rf_indexer_name'>) => p.rf_indexer_code==='FORA_RF'?'':p.rf_indexer_code==null?'Pendente':pendingName(p.rf_indexer_name);
export const rfPercentage = (value:number,total:number) => total>0?value/total*100:0;
export const isRfBucket = (code:string) => code!=='FORA_RF';
export function fixedIncomeAllocations(allocations:Allocation[],mode:Mode){
  const rows=sortAllocations(allocations.filter(row=>row.dimension==='RF_INDEXER'));
  const total=rows.filter(row=>isRfBucket(row.bucket_code)).reduce((sum,row)=>sum+valueFor(row,mode),0);
  const chartRows=rows.filter(row=>isRfBucket(row.bucket_code));
  return {rows,total,chartRows};
}
export function fixedIncomeCrossTab(positions:Position[],mode:Mode){
  const columns=new Map<string,string>();
  for(const p of positions){
    if(p.rf_indexer_code==null||p.rf_indexer_code==='FORA_RF')continue;
    if(!columns.has(p.rf_indexer_code))columns.set(p.rf_indexer_code,pendingName(p.rf_indexer_name));
  }
  const cols=[...columns].sort(([,a],[,b])=>a.localeCompare(b,'pt-BR')).map(([code,label])=>({code,label}));
  const grouped=new Map<string,Record<string,number>>();
  const totals:Record<string,number>=Object.fromEntries(cols.map(c=>[c.code,0]));
  for(const p of positions){
    if(p.rf_indexer_code==null||p.rf_indexer_code==='FORA_RF')continue;
    const code=p.rf_indexer_code;
    const name=pendingName(p.asset_class_name);
    const values=grouped.get(name)??Object.fromEntries(cols.map(c=>[c.code,0]));
    const value=mode==='gross'?p.gross_value:p.net_value;
    values[code]=(values[code]??0)+value;
    totals[code]=(totals[code]??0)+value;
    grouped.set(name,values);
  }
  const sum=(values:Record<string,number>)=>cols.reduce((total,c)=>total+(values[c.code]??0),0);
  return {cols,rows:[...grouped].sort(([a],[b])=>a.localeCompare(b,'pt-BR')).map(([name,values])=>({name,values,total:sum(values)})),totals,total:sum(totals)};
}
