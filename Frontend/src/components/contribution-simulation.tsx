import {useEffect,useState} from 'react';
import {Link} from '@tanstack/react-router';
import {ArrowLeft,Calculator,Copy,TriangleAlert} from 'lucide-react';
import {toast} from 'sonner';
import {Button} from '@/components/ui/button';
import {Input} from '@/components/ui/input';
import {Tabs,TabsList,TabsTrigger} from '@/components/ui/tabs';
import {PortfolioShell} from '@/components/portfolio-shell';
import {usePortfolio} from '@/components/portfolio-data';
import {BeforeAfter,OrderCard,SimulationDisclaimer,SimulationFailureCard,SimulationSkeleton,SimulationWarnings} from '@/components/simulation-parts';
import {currency,date} from '@/lib/portfolio';
import type {HolderType} from '@/lib/goals';
import {contributionRequest,maskCurrencyInput,ordersSummary,toNumber,type ContributionResult,type SimulationBasis,type SimulationFailure} from '@/lib/simulation';
import {simulateContribution} from '@/lib/simulation.invoke';

type State={status:'idle'}|{status:'loading'}|{status:'failure';failure:Exclude<SimulationFailure,{kind:'OTHER'}>}|{status:'done';result:ContributionResult};
const bases=[['GROSS','Bruto'],['NET','Líquido']] as const;

export function ContributionSimulationPage({holder,onHolderChange}:{holder:HolderType;onHolderChange:(holder:HolderType)=>void}){
  const {user}=usePortfolio();
  const [amount,setAmount]=useState<{display:string;amount:string|null}>({display:'',amount:null});
  const [basis,setBasis]=useState<SimulationBasis>('GROSS');
  const [state,setState]=useState<State>({status:'idle'});
  // Um resultado vale só para a carteira, base e usuário que o geraram.
  useEffect(()=>setState({status:'idle'}),[holder,basis,user?.id]);
  const request=contributionRequest(holder,amount.amount,basis);
  const loading=state.status==='loading';
  const run=async()=>{
    if(!request||loading)return;
    setState({status:'loading'});
    try{
      const outcome=await simulateContribution(request);
      if(outcome.ok){setState({status:'done',result:outcome.result});return}
      if(outcome.failure.kind==='OTHER'){toast.error(outcome.failure.message);setState({status:'idle'});return}
      setState({status:'failure',failure:outcome.failure});
    }catch{toast.error('Falha na simulação');setState({status:'idle'})}
  };
  const copyOrders=async(result:ContributionResult)=>{
    try{await navigator.clipboard.writeText(ordersSummary(result,currency));toast.success('Ordens copiadas')}
    catch{toast.error('Não foi possível copiar as ordens')}
  };
  const result=state.status==='done'?state.result:null;
  const unallocated=result?toNumber(result.unallocated)??0:0;
  return <PortfolioShell>
    <div className="flex flex-wrap items-center justify-between gap-4"><div><h1 className="page-title flex items-center gap-3"><Calculator className="text-primary"/>Simular aporte</h1><p className="page-subtitle">Veja como um aporte seria distribuído segundo o objetivo da carteira. Nada é salvo.</p></div><Button asChild variant="outline"><Link to="/objetivos" search={{carteira:holder}}><ArrowLeft/>Voltar aos objetivos</Link></Button></div>
    <form className="sim-form" onSubmit={event=>{event.preventDefault();void run()}}>
      <div><span className="goal-main-label">Carteira</span><Tabs value={holder} onValueChange={value=>{if(value==='PF'||value==='PJ')onHolderChange(value)}}><TabsList><TabsTrigger disabled={loading} value="PF">PF</TabsTrigger><TabsTrigger disabled={loading} value="PJ">PJ</TabsTrigger></TabsList></Tabs></div>
      <label className="sim-amount"><span className="goal-main-label">Valor do aporte</span><div className="relative"><span className="absolute left-3 top-2 text-xs text-muted-foreground">R$</span><Input inputMode="numeric" className="pl-9 text-right tabular-nums" placeholder="0,00" value={amount.display} disabled={loading} onChange={event=>setAmount(maskCurrencyInput(event.target.value))} aria-invalid={amount.display!==''&&!request}/></div></label>
      <div><span className="goal-main-label">Base</span><div className="segment" role="group" aria-label="Base">{bases.map(([value,label])=><Button key={value} type="button" size="sm" variant="ghost" disabled={loading} data-active={basis===value} aria-pressed={basis===value} onClick={()=>setBasis(value)}>{label}</Button>)}</div></div>
      <Button type="submit" disabled={!request||loading}><Calculator/>{loading?'Simulando…':'Simular'}</Button>
    </form>
    {state.status==='loading'&&<SimulationSkeleton/>}
    {state.status==='failure'&&<SimulationFailureCard failure={state.failure} holder={holder}/>}
    {result&&<>
      <div className="mt-8 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground"><span>Objetivo: <strong className="text-foreground">{result.goalName}</strong></span><span>Posição em <strong className="text-foreground">{date(result.asOfDate)}</strong></span><span>Base: {result.basis==='NET'?'líquida':'bruta'}</span></div>
      <div className="sim-kpis"><div className="kpi-card featured"><div className="kpi-label">Aporte</div><div className="kpi-value">{currency(toNumber(result.contribution))}</div></div><div className="kpi-card"><div className="kpi-label">Patrimônio após o aporte</div><div className="kpi-value">{currency(toNumber(result.total))}</div></div><div className="kpi-card"><div className="kpi-label">Total em compras</div><div className="kpi-value">{currency(toNumber(result.totalBought))}</div></div></div>
      {unallocated>0&&<div className="warning-banner" role="status"><TriangleAlert size={17}/><p>{currency(unallocated)} não foram alocados (ordens abaixo do mínimo)</p></div>}
      <section className="mt-10"><h2 className="section-title">Ordens sugeridas</h2>{result.orders.length===0?<p className="mt-3 text-muted-foreground">Nenhuma ordem sugerida para este aporte.</p>:<div className="sim-orders">{result.orders.map((order,index)=><OrderCard key={`${order.label}-${index}`} order={order}/>)}</div>}</section>
      <BeforeAfter allocation={result.allocation}/>
      <SimulationWarnings warnings={result.warnings}/>
    </>}
    <SimulationDisclaimer action={<Button type="button" variant="outline" size="sm" disabled={!result||result.orders.length===0} onClick={()=>result&&void copyOrders(result)}><Copy/>Copiar ordens</Button>}>Simulação educacional baseada nos seus próprios alvos. Não é recomendação de investimento.</SimulationDisclaimer>
  </PortfolioShell>;
}
