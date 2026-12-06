import {describe,it,expect} from 'vitest';
import {dimensions,filterPositions,weightFor,type Allocation,type Position} from '@/lib/portfolio';
import {fixedIncomeAllocations,fixedIncomeCrossTab,rfIndexerLabel,rfPercentage} from '@/lib/portfolio-rf';
import {positions} from '@/lib/portfolio-demo';

const allocation=(code:string,gross:number,net:number):Allocation=>({dimension:'RF_INDEXER',bucket_code:code,bucket_name:code,gross_value:gross,net_value:net,weight_pct_gross:12,weight_pct_net:11,positions_count:1,sort_order:0});
const allocations=[allocation('POS_FIXADO',300,240),allocation('PREFIXADO',200,180),allocation('INFLACAO',100,80),allocation('MULTI_INDEXADOR',70,60),allocation('FORA_RF',900,850),allocation('__NAO_CLASSIFICADO__',50,40),{...allocation('OTHER',999,999),dimension:'STRATEGY'}];
const rfNames:Record<string,string>={POS_FIXADO:'Pós-fixado CDI/Selic',PREFIXADO:'Prefixado',INFLACAO:'Inflação',MULTI_INDEXADOR:'Multi-indexador'};
const position=(code:string|null,gross:number,net:number,name:string|null='Renda fixa'):Position=>{const base=positions[0];if(!base)throw new Error('Missing test fixture');return {...base,id:`${code}-${gross}`,rf_indexer_code:code,rf_indexer_name:code?rfNames[code]??code:null,asset_class_name:name,gross_value:gross,net_value:net};};
const rows=[position('POS_FIXADO',100,90),position('POS_FIXADO',50,40),position('PREFIXADO',200,160),position('INFLACAO',300,270,'Tesouro'),position('MULTI_INDEXADOR',40,35),position('FORA_RF',900,800),position(null,500,400),position('__NAO_CLASSIFICADO__',100,80),position('INFLACAO',25,20,null)];

describe('RF indexer rules',()=>{
  it('places RF_INDEXER between STRATEGY and LIQUIDITY',()=>{expect(dimensions.map(d=>d.key).slice(1,4)).toEqual(['STRATEGY','RF_INDEXER','LIQUIDITY']);});
  it('totals every RF_INDEXER bucket except FORA_RF, including new and unclassified buckets',()=>{expect(fixedIncomeAllocations(allocations,'gross').total).toBe(720);});
  it('uses net allocations for the net RF total',()=>{expect(fixedIncomeAllocations(allocations,'net').total).toBe(600);});
  it('includes every bucket except FORA_RF in the donut',()=>{expect(fixedIncomeAllocations(allocations,'gross').chartRows.map(r=>r.bucket_code)).toEqual(['POS_FIXADO','PREFIXADO','INFLACAO','MULTI_INDEXADOR','__NAO_CLASSIFICADO__']);});
  it('keeps FORA_RF available in the allocation table',()=>{expect(fixedIncomeAllocations(allocations,'gross').rows.map(r=>r.bucket_code)).toContain('FORA_RF');});
  it('calculates RF share from the RF total instead of portfolio weights',()=>{expect(rfPercentage(300,720)).toBeCloseTo(41.666667);});
  it('preserves published portfolio weights in both modes',()=>{const row=allocation('POS_FIXADO',300,240);expect(weightFor(row,'gross')).toBe(12);expect(weightFor(row,'net')).toBe(11);});
  it('avoids invalid percentages when no RF balance exists',()=>{expect(rfPercentage(0,0)).toBe(0);expect(fixedIncomeAllocations([],'gross').total).toBe(0);});
  it('derives cross-tab columns from rf_indexer_name values present in positions, excluding FORA_RF and null',()=>{
    const cross=fixedIncomeCrossTab(rows,'gross');
    expect(cross.cols).toEqual([
      {code:'__NAO_CLASSIFICADO__',label:'__NAO_CLASSIFICADO__'},
      {code:'INFLACAO',label:'Inflação'},
      {code:'MULTI_INDEXADOR',label:'Multi-indexador'},
      {code:'POS_FIXADO',label:'Pós-fixado CDI/Selic'},
      {code:'PREFIXADO',label:'Prefixado'},
    ]);
  });
  it('cross-tabulates all non-FORA_RF codes with row and column totals',()=>{
    const cross=fixedIncomeCrossTab(rows,'gross');
    expect(cross.rows.find(r=>r.name==='Renda fixa')).toEqual({name:'Renda fixa',values:{POS_FIXADO:150,PREFIXADO:200,INFLACAO:0,MULTI_INDEXADOR:40,__NAO_CLASSIFICADO__:100},total:490});
    expect(cross.totals).toEqual({POS_FIXADO:150,PREFIXADO:200,INFLACAO:325,MULTI_INDEXADOR:40,__NAO_CLASSIFICADO__:100});expect(cross.total).toBe(815);
    expect(cross.rows.find(r=>r.name==='Pendente')?.total).toBe(25);
  });
  it('uses net position values in the net cross-tab',()=>{const cross=fixedIncomeCrossTab(rows,'net');expect(cross.totals).toEqual({POS_FIXADO:130,PREFIXADO:160,INFLACAO:290,MULTI_INDEXADOR:35,__NAO_CLASSIFICADO__:80});expect(cross.total).toBe(695);});
  it('returns an empty cross-tab when no classified RF positions exist',()=>{expect(fixedIncomeCrossTab([position('FORA_RF',100,90),position(null,50,40)],'gross')).toEqual({cols:[],rows:[],totals:{},total:0});});
  it('leaves the indexer blank for FORA_RF',()=>{expect(rfIndexerLabel(position('FORA_RF',1,1))).toBe('');});
  it('marks a null indexer code pending even with a stale name',()=>{expect(rfIndexerLabel({...position(null,1,1),rf_indexer_name:'Pós-fixado'})).toBe('Pendente');});
  it('filters positions using rf_indexer_name',()=>{expect(filterPositions(rows,'',{rf_indexer_name:'Pós-fixado CDI/Selic'}).map(p=>p.gross_value)).toEqual([100,50]);});
});
