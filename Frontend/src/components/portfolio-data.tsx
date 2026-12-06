import {createContext,useContext,useState,type ReactNode} from 'react';
import type {User} from '@supabase/supabase-js';
import {useQuery} from '@tanstack/react-query';
import {useServerFn} from '@tanstack/react-start';
import {getPortfolio,getPortfolioAllocations} from '@/lib/portfolio.functions';
import type {AllocationScope,PortfolioData} from '@/lib/portfolio-read';

const empty:PortfolioData={summary:null,allocations:[],positions:[],accounts:[],pending:[]};
const Context=createContext({user:null as User|null,authLoading:true,data:empty,loading:false,error:null as Error|null,refresh:()=>{},allocationScope:'TOTAL' as AllocationScope,setAllocationScope:(_scope:AllocationScope)=>{}});
export const usePortfolio=()=>useContext(Context);
export function LivePortfolioProvider({children,user,authLoading}:{children:ReactNode;user:User|null;authLoading:boolean}){
  const fetchPortfolio=useServerFn(getPortfolio);
  const fetchAllocations=useServerFn(getPortfolioAllocations);
  const [allocationScope,setAllocationScope]=useState<AllocationScope>('TOTAL');
  const query=useQuery({queryKey:['portfolio',user?.id],queryFn:()=>fetchPortfolio(),enabled:!!user&&!authLoading,retry:false,staleTime:60000});
  const allocationQuery=useQuery({queryKey:['portfolio-allocations',user?.id,allocationScope],queryFn:()=>fetchAllocations({data:allocationScope}),enabled:!!user&&!authLoading&&allocationScope!=='TOTAL',retry:false,staleTime:60000});
  const baseData=user?(query.data??empty):empty;
  const data=allocationScope==='TOTAL'?baseData:{...baseData,allocations:allocationQuery.data??[]};
  const error=query.error??allocationQuery.error;
  return <Context.Provider value={{user,authLoading,data,loading:!!user&&(query.isPending||(allocationScope!=='TOTAL'&&allocationQuery.isPending)),error,refresh:()=>{void query.refetch();if(allocationScope!=='TOTAL')void allocationQuery.refetch()},allocationScope,setAllocationScope}}>{children}</Context.Provider>;
}