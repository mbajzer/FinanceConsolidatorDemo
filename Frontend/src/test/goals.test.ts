import {describe,expect,it} from 'vitest';
import {distributeRemainder,goalConstraints,goalPayload,goalSaveSchema,makeGoalForm,parsePtNumber,preferPersonalBuckets,sumTargets,targetError,validateGoalForm,type GoalBucket,type GoalPageData} from '@/lib/goals';

function item<T>(rows:T[],index:number):T{const row=rows[index];if(row===undefined)throw new Error('Missing test fixture');return row}
const buckets:GoalBucket[]=[{id:'rf',dimension:'RF_INDEXER',code:'DYNAMIC',name:'Diversificada',sort_order:1,user_id:null},{id:'out',dimension:'RF_INDEXER',code:'FORA_RF',name:'Fora RF',sort_order:2,user_id:null},{id:'str',dimension:'STRATEGY',code:'STR',name:'Estratégia',sort_order:1,user_id:null}];
const data:GoalPageData={goal:null,buckets,allocations:[]};
const validForm=()=>{const form=makeGoalForm(data,'PF');item(form.targets,0).target='80,00';item(form.targets,1).target='20,00';item(form.targets,2).target='100,00';return form};

describe('Objetivos rules',()=>{
  it.each(['PF','PJ'] as const)('names a new %s goal and enables both dimensions with zero targets',holder=>{const form=makeGoalForm(data,holder);expect(form.name).toBe(`Objetivo ${holder}`);expect(form.enabled).toEqual({RF_INDEXER:true,STRATEGY:true});expect(form.targets.map(row=>row.target)).toEqual(['0,00','0,00','0,00'])});
  it('defaults to a 5 pp rebalance band',()=>expect(parsePtNumber(makeGoalForm(data,'PF').bandPct)).toBe(5));
  it('defaults to R$ 1000 minimum order',()=>expect(parsePtNumber(makeGoalForm(data,'PF').minOrderAmount)).toBe(1000));
  it('disallows loss sales by default',()=>expect(goalConstraints(null).allowLossSales).toBe(false));
  it('locks Previdência and Cripto by default',()=>expect(goalConstraints(null).lockedAssetTypes).toEqual(['PENSION','CRYPTO']));
  it('locks FMP and FGTS name fragments by default',()=>expect(goalConstraints(null).lockedNamePatterns).toEqual(['FMP','FGTS']));
  it('prefers the personal bucket for dimension and code and keeps dynamic buckets',()=>{const result=preferPersonalBuckets([...buckets,{...item(buckets,0),id:'personal',user_id:'owner',name:'Pessoal'}]);expect(result.map(row=>row.id)).toEqual(['personal','out','str'])});
  it('requires at least one enabled dimension',()=>{const form=validForm();form.enabled={RF_INDEXER:false,STRATEGY:false};expect(validateGoalForm(form,'PF').success).toBe(false)});
  it('requires each enabled dimension to total 100',()=>{const form=validForm();item(form.targets,2).target='87,00';expect(validateGoalForm(form,'PF').success).toBe(false)});
  it('accepts 0.01 tolerance and rejects 0.02 deviation',()=>{const payload=goalPayload(validForm(),'PF');item(payload.targets,0).target_pct=79.99;expect(goalSaveSchema.safeParse(payload).success).toBe(true);item(payload.targets,0).target_pct=79.98;expect(goalSaveSchema.safeParse(payload).success).toBe(false)});
  it('ignores disabled dimensions in saving and validation',()=>{const form=validForm();form.enabled.STRATEGY=false;item(form.targets,2).target='invalid';expect(validateGoalForm(form,'PF').success).toBe(true);expect(goalPayload(form,'PF').targets).toHaveLength(2)});
  it('sends every enabled bucket including FORA_RF and zero targets as numbers',()=>{const form=validForm();item(form.targets,0).target='100,00';item(form.targets,1).target='0,00';const payload=goalPayload(form,'PF');expect(item(payload.targets,1)).toEqual({dimension:'RF_INDEXER',bucket_code:'FORA_RF',target_pct:0});expect(payload.minOrderAmount).toBe(1000)});
  it.each(['-1','101','0,001','abc'])('rejects invalid target %s',value=>{const form=validForm();item(form.targets,0).target=value;expect(targetError(item(form.targets,0))).not.toBeNull();expect(validateGoalForm(form,'PF').success).toBe(false)});
  it('requires minimum ≤ target ≤ maximum',()=>{const row=item(validForm().targets,0);expect(targetError({...row,min:'81,00'})).not.toBeNull();expect(targetError({...row,max:'79,00'})).not.toBeNull();expect(targetError({...row,min:'75,00',max:'85,00'})).toBeNull()});
  it('rejects malformed optional bounds instead of omitting them',()=>{const form=validForm();item(form.targets,0).min='abc';expect(validateGoalForm(form,'PF').success).toBe(false)});
  it('omits empty optional bounds so the general band applies',()=>{const payload=goalPayload(validForm(),'PF');expect(item(payload.targets,0)).not.toHaveProperty('min_pct');expect(item(payload.targets,0)).not.toHaveProperty('max_pct')});
  it('distributes the remaining 13% only to the selected bucket',()=>{const form=validForm();item(form.targets,0).target='67,00';const rows=distributeRemainder(form.targets,'RF_INDEXER','FORA_RF');expect(item(rows,0).target).toBe('67,00');expect(item(rows,1).target).toBe('33,00');expect(sumTargets(rows,'RF_INDEXER')).toBe(100)});
  it('parses Brazilian currency and comma percentages',()=>{expect(parsePtNumber('1.000,00')).toBe(1000);expect(parsePtNumber('87,25')).toBe(87.25);expect(parsePtNumber('1e2')).toBeNull()});
  it('restores saved dimensions, targets, bounds and empty locks rather than defaults',()=>{const form=makeGoalForm({...data,goal:{id:'saved',name:'Reserva',rebalance_band_pct:3,min_order_amount:500,constraints:{lockedAssetTypes:[],lockedNamePatterns:[],allowLossSales:true},targets:[{dimension:'STRATEGY',bucket_code:'STR',bucket_name:'Estratégia',sort_order:1,target_pct:100,min_pct:95,max_pct:100}]}},'PJ');expect(form.enabled).toEqual({RF_INDEXER:false,STRATEGY:true});expect(item(form.targets,2).min).toBe('95,00');expect(form.lockedAssetTypes).toEqual([]);expect(form.allowLossSales).toBe(true)});
});