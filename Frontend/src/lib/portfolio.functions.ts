import {createServerFn} from '@tanstack/react-start';
import {requireSupabaseAuth} from '@/integrations/supabase/auth-middleware';
import {readAllocations,readPortfolio,type AllocationScope} from './portfolio-read';

export const getPortfolio=createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).handler(async({context})=>readPortfolio(context.supabase));
export const getPortfolioAllocations=createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).inputValidator((scope:AllocationScope)=>{
  if(!['TOTAL','PF','PJ'].includes(scope))throw new Error('Escopo de carteira inválido');
  return scope;
}).handler(async({data,context})=>readAllocations(context.supabase,data));