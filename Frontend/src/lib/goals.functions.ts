import {createServerFn} from '@tanstack/react-start';
import {z} from 'zod';
import {requireSupabaseAuth} from '@/integrations/supabase/auth-middleware';
import type {Database,Json} from '@/integrations/supabase/types';
import {goalDimensions,goalSaveSchema,preferPersonalBuckets,type ActiveGoal,type GoalBucket,type GoalDimension,type GoalPageData} from './goals';

async function readPages<T>(fetchPage:(from:number,to:number)=>PromiseLike<{data:T[]|null;error:{message:string}|null}>):Promise<T[]>{
  const rows:T[]=[];
  for(let from=0;;from+=1000){const result=await fetchPage(from,from+999);if(result.error)throw new Error(result.error.message);const page=result.data??[];rows.push(...page);if(page.length<1000)return rows;}
}

const holderSchema=z.enum(['PF','PJ']);
type GoalRow=Pick<Database['public']['Tables']['goals']['Row'],'id'|'name'|'rebalance_band_pct'|'min_order_amount'|'constraints'>&{
  goal_target_allocations:Array<{dimension:GoalDimension;target_pct:number;min_pct:number|null;max_pct:number|null;allocation_buckets:{code:string;name:string;sort_order:number}|null}>;
};

export const getGoalPageData=createServerFn({method:'GET'})
  .middleware([requireSupabaseAuth])
  .inputValidator((input:unknown)=>holderSchema.parse(input))
  .handler(async({data,context}):Promise<GoalPageData>=>{
    const [goalResult,bucketResult,allocationResult]=await Promise.all([
      context.supabase.from('goals').select('id,name,rebalance_band_pct,min_order_amount,constraints,goal_target_allocations(dimension,target_pct,min_pct,max_pct,allocation_buckets!goal_target_allocations_bucket_id_allocation_buckets_id_fk(code,name,sort_order))').eq('holder_type',data).eq('is_active',true).maybeSingle(),
      readPages((from,to)=>context.supabase.from('allocation_buckets').select('id,dimension,code,name,sort_order,user_id').in('dimension',goalDimensions).order('sort_order').order('id').range(from,to)),
      readPages((from,to)=>context.supabase.from('portfolio_allocations').select('dimension,bucket_code,bucket_name,gross_value,weight_pct_gross').eq('scope',data).in('dimension',goalDimensions).order('dimension').order('bucket_code').range(from,to)),
    ]);
    if(goalResult.error)throw new Error(goalResult.error.message);
    const goalRow=goalResult.data as GoalRow|null;
    const goal:ActiveGoal|null=goalRow?{
      id:goalRow.id,name:goalRow.name,rebalance_band_pct:goalRow.rebalance_band_pct,min_order_amount:goalRow.min_order_amount,constraints:goalRow.constraints,
      targets:goalRow.goal_target_allocations.flatMap(target=>target.allocation_buckets?[{dimension:target.dimension,bucket_code:target.allocation_buckets.code,bucket_name:target.allocation_buckets.name,sort_order:target.allocation_buckets.sort_order,target_pct:target.target_pct,min_pct:target.min_pct,max_pct:target.max_pct}]:[]),
    }:null;
    return {
      goal,
      buckets:preferPersonalBuckets(bucketResult as GoalBucket[]),
      allocations:allocationResult.filter(row=>goalDimensions.includes(row.dimension as GoalDimension)).map(row=>({...row,dimension:row.dimension as GoalDimension})),
    };
  });

export const saveGoal=createServerFn({method:'POST'})
  .middleware([requireSupabaseAuth])
  .inputValidator((input:unknown)=>goalSaveSchema.parse(input))
  .handler(async({data,context})=>{
    const {error}=await context.supabase.rpc('save_goal',{
      p_holder_type:data.holderType,
      p_name:data.name,
      p_band_pct:data.bandPct,
      p_min_order_amount:data.minOrderAmount,
      p_allow_loss_sales:data.allowLossSales,
      p_locked_asset_types:data.lockedAssetTypes,
      p_locked_name_patterns:data.lockedNamePatterns,
      p_targets:data.targets as unknown as Json,
    });
    if(error)throw new Error(error.message);
    return {ok:true};
  });