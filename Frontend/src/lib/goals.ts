import {z} from 'zod';
import type {Json} from '@/integrations/supabase/types';

export const goalDimensions=['RF_INDEXER','STRATEGY'] as const;
export type GoalDimension=(typeof goalDimensions)[number];
export type HolderType='PF'|'PJ';
export const holderSearch=(search:Record<string,unknown>):{carteira?:HolderType}=>search['carteira']==='PF'||search['carteira']==='PJ'?{carteira:search['carteira']}:{};

export interface GoalBucket {id:string;dimension:GoalDimension;code:string;name:string;sort_order:number;user_id:string|null}
export interface GoalAllocation {dimension:GoalDimension;bucket_code:string;bucket_name:string;gross_value:number;weight_pct_gross:number}
export interface GoalTarget {dimension:GoalDimension;bucket_code:string;bucket_name:string;sort_order:number;target_pct:number;min_pct:number|null;max_pct:number|null}
export interface ActiveGoal {id:string;name:string;rebalance_band_pct:number;min_order_amount:number;constraints:Json;targets:GoalTarget[]}
export interface GoalPageData {goal:ActiveGoal|null;buckets:GoalBucket[];allocations:GoalAllocation[]}
export interface EditableTarget {dimension:GoalDimension;bucket_code:string;target:string;min:string;max:string;bandOpen:boolean}
export interface GoalSaveInput {holderType:HolderType;name:string;bandPct:number;minOrderAmount:number;allowLossSales:boolean;lockedAssetTypes:string[];lockedNamePatterns:string[];targets:Array<{dimension:GoalDimension;bucket_code:string;target_pct:number;min_pct?:number;max_pct?:number}>}

const decimalNumber=(max:number)=>z.number().finite().min(0).max(max).refine(value=>Math.abs(value*100-Math.round(value*100))<1e-7,'Use no máximo duas casas decimais');
const targetSchema=z.object({
  dimension:z.enum(goalDimensions),
  bucket_code:z.string().trim().min(1).max(100),
  target_pct:decimalNumber(100),
  min_pct:decimalNumber(100).optional(),
  max_pct:decimalNumber(100).optional(),
}).superRefine((target,context)=>{
  if(target.min_pct!==undefined&&target.min_pct>target.target_pct)context.addIssue({code:z.ZodIssueCode.custom,message:'O mínimo não pode ser maior que o alvo'});
  if(target.max_pct!==undefined&&target.max_pct<target.target_pct)context.addIssue({code:z.ZodIssueCode.custom,message:'O máximo não pode ser menor que o alvo'});
});

export const goalSaveSchema=z.object({
  holderType:z.enum(['PF','PJ']),
  name:z.string().trim().min(1,'Informe o nome do objetivo').max(100,'O nome deve ter no máximo 100 caracteres'),
  bandPct:decimalNumber(100),
  minOrderAmount:decimalNumber(1_000_000_000),
  allowLossSales:z.boolean(),
  lockedAssetTypes:z.array(z.enum(['PENSION','CRYPTO','FUND','FIXED_INCOME','TREASURY','STOCK','FII','ETF','BDR','OTHER'])).max(10),
  lockedNamePatterns:z.array(z.string().trim().min(1).max(100)).max(50),
  targets:z.array(targetSchema).min(1,'Use ao menos uma dimensão').max(500),
}).superRefine((value,context)=>{
  for(const dimension of goalDimensions){
    const targets=value.targets.filter(target=>target.dimension===dimension);
    if(targets.length===0)continue;
    const sum=targets.reduce((total,target)=>total+target.target_pct,0);
    if(Math.abs(sum-100)>0.010000001)context.addIssue({code:z.ZodIssueCode.custom,message:`Os alvos de ${dimension} precisam somar 100%`,path:['targets']});
  }
});

export function parsePtNumber(value:string):number|null{
  const text=value.trim();
  if(!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(text))return null;
  const normalized=text.replace(/\./g,'').replace(',','.');
  const number=Number(normalized);
  return Number.isFinite(number)?number:null;
}

export function formatEditableNumber(value:number|null|undefined):string{return value==null?'':new Intl.NumberFormat('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2}).format(value)}

export function preferPersonalBuckets(rows:GoalBucket[]):GoalBucket[]{
  const selected=new Map<string,GoalBucket>();
  for(const row of rows){
    const key=`${row.dimension}:${row.code}`;
    const current=selected.get(key);
    if(!current||(row.user_id!==null&&current.user_id===null))selected.set(key,row);
  }
  return [...selected.values()].sort((a,b)=>goalDimensions.indexOf(a.dimension)-goalDimensions.indexOf(b.dimension)||a.sort_order-b.sort_order||a.name.localeCompare(b.name,'pt-BR'));
}

export function sumTargets(rows:EditableTarget[],dimension:GoalDimension):number{return rows.filter(row=>row.dimension===dimension).reduce((sum,row)=>sum+(parsePtNumber(row.target)??0),0)}

export function targetError(row:EditableTarget):string|null{
  const target=parsePtNumber(row.target);
  const min=parsePtNumber(row.min);
  const max=parsePtNumber(row.max);
  if(target===null||target<0||target>100)return 'Informe um alvo entre 0 e 100';
  if(row.min.trim()!==''&&min===null)return 'Informe um mínimo válido com até duas casas decimais';
  if(row.max.trim()!==''&&max===null)return 'Informe um máximo válido com até duas casas decimais';
  if(min!==null&&(min<0||min>100||min>target))return 'Mínimo deve ser menor ou igual ao alvo';
  if(max!==null&&(max<0||max>100||max<target))return 'Máximo deve ser maior ou igual ao alvo';
  return null;
}

export function goalConstraints(value:Json):{allowLossSales:boolean;lockedAssetTypes:string[];lockedNamePatterns:string[]}{
  if(!value||typeof value!=='object'||Array.isArray(value))return {allowLossSales:false,lockedAssetTypes:['PENSION','CRYPTO'],lockedNamePatterns:['FMP','FGTS']};
  const types=Array.isArray(value['lockedAssetTypes'])?value['lockedAssetTypes'].filter((item):item is string=>typeof item==='string'):['PENSION','CRYPTO'];
  const patterns=Array.isArray(value['lockedNamePatterns'])?value['lockedNamePatterns'].filter((item):item is string=>typeof item==='string'):['FMP','FGTS'];
  return {allowLossSales:value['allowLossSales']===true,lockedAssetTypes:types,lockedNamePatterns:patterns};
}

export interface GoalFormState {name:string;enabled:Record<GoalDimension,boolean>;targets:EditableTarget[];bandPct:string;minOrderAmount:string;allowLossSales:boolean;lockedAssetTypes:string[];lockedNamePatterns:string[]}
export function makeGoalForm(data:GoalPageData,holder:HolderType):GoalFormState{
  const constraints=goalConstraints(data.goal?.constraints??null);
  const enabled=new Set(data.goal?.targets.map(target=>target.dimension)??goalDimensions);
  return {name:data.goal?.name??`Objetivo ${holder}`,enabled:{RF_INDEXER:enabled.has('RF_INDEXER'),STRATEGY:enabled.has('STRATEGY')},targets:data.buckets.map(bucket=>{
    const saved=data.goal?.targets.find(target=>target.dimension===bucket.dimension&&target.bucket_code===bucket.code);
    return {dimension:bucket.dimension,bucket_code:bucket.code,target:formatEditableNumber(saved?.target_pct??0),min:formatEditableNumber(saved?.min_pct),max:formatEditableNumber(saved?.max_pct),bandOpen:saved?.min_pct!=null||saved?.max_pct!=null};
  }),bandPct:formatEditableNumber(data.goal?.rebalance_band_pct??5),minOrderAmount:formatEditableNumber(data.goal?.min_order_amount??1000),...constraints};
}
export function goalPayload(form:GoalFormState,holderType:HolderType):GoalSaveInput{
  return {holderType,name:form.name,bandPct:parsePtNumber(form.bandPct)??NaN,minOrderAmount:parsePtNumber(form.minOrderAmount)??NaN,allowLossSales:form.allowLossSales,lockedAssetTypes:form.lockedAssetTypes,lockedNamePatterns:form.lockedNamePatterns,targets:form.targets.filter(target=>form.enabled[target.dimension]).map(target=>({dimension:target.dimension,bucket_code:target.bucket_code,target_pct:parsePtNumber(target.target)??NaN,...(target.min.trim()===''?{}:{min_pct:parsePtNumber(target.min)??NaN}),...(target.max.trim()===''?{}:{max_pct:parsePtNumber(target.max)??NaN})}))};
}
export function validateGoalForm(form:GoalFormState,holder:HolderType){return goalSaveSchema.safeParse(goalPayload(form,holder))}
export function distributeRemainder(rows:EditableTarget[],dimension:GoalDimension,code:string):EditableTarget[]{
  const difference=100-sumTargets(rows,dimension);
  return rows.map(row=>row.dimension===dimension&&row.bucket_code===code?{...row,target:formatEditableNumber(Math.max(0,Math.min(100,(parsePtNumber(row.target)??0)+difference)))}:row);
}
export function goalFormFingerprint(form:GoalFormState):string{return JSON.stringify({...form,targets:form.targets.map(({bandOpen,...target})=>target)})}