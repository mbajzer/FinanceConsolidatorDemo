import type {z} from 'zod';
import {supabase} from '@/integrations/supabase/client';
import {contributionResultSchema,rebalanceResultSchema,simulationFailure,type ContributionRequest,type ContributionResult,type RebalanceRequest,type RebalanceResult,type SimulationFailure} from './simulation';

export type SimulationOutcome<T>={ok:true;result:T}|{ok:false;failure:SimulationFailure};

// A Edge Function roda com o JWT do usuário (RLS) e não grava nada; o cliente do navegador já envia a sessão.
async function simulate<T>(body:ContributionRequest|RebalanceRequest,schema:z.ZodType<T,z.ZodTypeDef,unknown>):Promise<SimulationOutcome<T>>{
  const {data,error}=await supabase.functions.invoke('simular',{body});
  if(error){
    const context=(error as {context?:{json?:()=>Promise<unknown>}}).context;
    const errorBody=await context?.json?.().catch(()=>null);
    return {ok:false,failure:simulationFailure(errorBody)};
  }
  const parsed=schema.safeParse(data);
  return parsed.success?{ok:true,result:parsed.data}:{ok:false,failure:{kind:'OTHER',message:'Resposta inesperada da simulação'}};
}

export const simulateContribution=(request:ContributionRequest):Promise<SimulationOutcome<ContributionResult>>=>simulate(request,contributionResultSchema);
export const simulateRebalance=(request:RebalanceRequest):Promise<SimulationOutcome<RebalanceResult>>=>simulate(request,rebalanceResultSchema);
