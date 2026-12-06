import {describe,expect,it} from 'vitest';
import {buildDistributionRows,buildRfRows,buildCrossTabRows} from '@/lib/portfolio-export';
import type {Allocation,Position} from '@/lib/portfolio';

const alloc=(over:Partial<Allocation>):Allocation=>({dimension:'ASSET_CLASS',bucket_code:'X',bucket_name:'X',gross_value:0,net_value:0,weight_pct_gross:0,weight_pct_net:0,positions_count:0,sort_order:0,...over});

describe('buildDistributionRows',()=>{
  it('usa o rótulo da dimensão como cabeçalho e o modo líquido',()=>{
    const rows=buildDistributionRows([alloc({bucket_name:'Ações',gross_value:100,net_value:80,weight_pct_net:40,positions_count:3})],'net','Classe');
    expect(rows).toEqual([{'Classe':'Ações','Valor':80,'Peso (%)':40,'Ativos':3}]);
  });
});

describe('buildRfRows',()=>{
  const allocations=[
    alloc({dimension:'RF_INDEXER',bucket_code:'POS_FIXADO',gross_value:60,weight_pct_gross:30,sort_order:1}),
    alloc({dimension:'RF_INDEXER',bucket_code:'MULTI_INDEXADOR',bucket_name:'Multi-indexador (RF diversificada)',gross_value:20,weight_pct_gross:10,sort_order:2}),
    alloc({dimension:'RF_INDEXER',bucket_code:'PREFIXADO',gross_value:40,weight_pct_gross:20,sort_order:3}),
    alloc({dimension:'RF_INDEXER',bucket_code:'FORA_RF',gross_value:999,weight_pct_gross:50,sort_order:4}),
  ];
  it('calcula % da renda fixa excluindo FORA_RF do denominador',()=>{
    const rows=buildRfRows(allocations,'gross');
    expect(rows[0]).toMatchObject({'Indexador':'Pós-fixado CDI/Selic','Valor':60,'% do patrimônio':30});
    expect(rows[0]?.['% da renda fixa']).toBeCloseTo(50);
    expect(rows[2]?.['% da renda fixa']).toBeCloseTo(33.3333);
  });
  it('rotula buckets novos como MULTI_INDEXADOR sem fixar códigos',()=>{
    const rows=buildRfRows(allocations,'gross');
    expect(rows[1]).toMatchObject({'Indexador':'Multi-indexador (RF diversificada)','Valor':20});
    expect(rows[1]?.['% da renda fixa']).toBeCloseTo(16.6667);
  });
  it('mantém FORA_RF na listagem com % da renda fixa zerada em relação ao total RF',()=>{
    const rows=buildRfRows(allocations,'gross');
    expect(rows[3]).toMatchObject({'Indexador':'Fora da renda fixa local','% da renda fixa':0});
  });
});

describe('buildCrossTabRows',()=>{
  const pos=(over:Partial<Position>):Position=>({id:'1',name:'X',ticker:null,asset_class_name:'Renda fixa',strategy_name:null,liquidity_name:null,geography_name:null,currency_name:null,rf_indexer_code:'POS_FIXADO',rf_indexer_name:'Pós-fixado CDI/Selic',asset_type:'CDB',accounts:[],gross_value:10,net_value:9,weight_pct_gross:1,weight_pct_net:1,maturity_date:null,rate_type:null,rate:null,indexer:null,tax_exempt:null,quantity:null,cost_basis:null,...over});
  it('deriva as colunas dos rf_indexer_name presentes, exclui FORA_RF e adiciona linha de total',()=>{
    const rows=buildCrossTabRows([pos({gross_value:10}),pos({rf_indexer_code:'PREFIXADO',rf_indexer_name:'Prefixado',gross_value:5}),pos({rf_indexer_code:'MULTI_INDEXADOR',rf_indexer_name:'Multi-indexador (RF diversificada)',gross_value:7}),pos({rf_indexer_code:'FORA_RF',gross_value:100})],'gross');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({'Classe':'Renda fixa','Pós-fixado CDI/Selic':10,'Prefixado':5,'Multi-indexador (RF diversificada)':7,'Total':22});
    expect(rows[1]).toMatchObject({'Classe':'Total','Pós-fixado CDI/Selic':10,'Prefixado':5,'Multi-indexador (RF diversificada)':7,'Total':22});
  });
});
