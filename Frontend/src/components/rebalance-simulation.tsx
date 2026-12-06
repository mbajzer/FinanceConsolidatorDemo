import {useEffect,useState} from 'react';
import {Link} from '@tanstack/react-router';
import {ArrowDown,ArrowLeft,ChevronDown,CircleCheck,Info,LockKeyhole,Scale} from 'lucide-react';
import {toast} from 'sonner';
import {Button} from '@/components/ui/button';
import {Collapsible,CollapsibleContent,CollapsibleTrigger} from '@/components/ui/collapsible';
import {Tabs,TabsList,TabsTrigger} from '@/components/ui/tabs';
import {Tooltip,TooltipContent,TooltipProvider,TooltipTrigger} from '@/components/ui/tooltip';
import {PortfolioShell} from '@/components/portfolio-shell';
import {usePortfolio} from '@/components/portfolio-data';
import {BeforeAfter,OrderCard,SimulationDisclaimer,SimulationFailureCard,SimulationSkeleton,SimulationWarnings} from '@/components/simulation-parts';
import {currency,date} from '@/lib/portfolio';
import type {HolderType} from '@/lib/goals';
import {nothingToRebalance,ordersBySide,rebalanceRequest,toNumber,type RebalanceMode,type RebalanceResult,type SimulationBasis,type SimulationFailure} from '@/lib/simulation';
import {simulateRebalance} from '@/lib/simulation.invoke';

type State={status:'idle'}|{status:'loading'}|{status:'failure';failure:Exclude<SimulationFailure,{kind:'OTHER'}>}|{status:'done';result:RebalanceResult};
const modes=[['BAND_ONLY','Só o que saiu da banda'],['FULL','Levar tudo ao alvo']] as const;
const bases=[['GROSS','Bruto'],['NET','Líquido']] as const;

export function RebalanceSimulationPage({holder,onHolderChange}:{holder:HolderType;onHolderChange:(holder:HolderType)=>void}){
  const {user}=usePortfolio();
  const [mode,setMode]=useState<RebalanceMode>('BAND_ONLY');
  const [basis,setBasis]=useState<SimulationBasis>('GROSS');
  const [state,setState]=useState<State>({status:'idle'});
  // Um resultado vale só para a carteira e o usuário que o geraram; modo e base limpam no próprio clique.
  useEffect(()=>setState({status:'idle'}),[holder,user?.id]);
  const loading=state.status==='loading';
  const run=async(runMode:RebalanceMode=mode)=>{
    if(loading)return;
    setMode(runMode);setState({status:'loading'});
    try{
      const outcome=await simulateRebalance(rebalanceRequest(holder,runMode,basis));
      if(outcome.ok){setState({status:'done',result:outcome.result});return}
      if(outcome.failure.kind==='OTHER'){toast.error(outcome.failure.message);setState({status:'idle'});return}
      setState({status:'failure',failure:outcome.failure});
    }catch{toast.error('Falha na simulação');setState({status:'idle'})}
  };
  const result=state.status==='done'?state.result:null;
  const idle=result!==null&&nothingToRebalance(result);
  const {sells,buys}=ordersBySide(result?.orders??[]);
  return <PortfolioShell>
    <div className="flex flex-wrap items-center justify-between gap-4"><div><h1 className="page-title flex items-center gap-3"><Scale className="text-primary"/>Simular rebalanceamento</h1><p className="page-subtitle">Veja quais vendas e compras levariam a carteira de volta ao objetivo. Nada é salvo.</p></div><Button asChild variant="outline"><Link to="/objetivos" search={{carteira:holder}}><ArrowLeft/>Voltar aos objetivos</Link></Button></div>
    <form className="sim-form" onSubmit={event=>{event.preventDefault();void run()}}>
      <div><span className="goal-main-label">Carteira</span><Tabs value={holder} onValueChange={value=>{if(value==='PF'||value==='PJ')onHolderChange(value)}}><TabsList><TabsTrigger disabled={loading} value="PF">PF</TabsTrigger><TabsTrigger disabled={loading} value="PJ">PJ</TabsTrigger></TabsList></Tabs></div>
      <div><span className="goal-main-label flex items-center gap-1.5">Modo<TooltipProvider delayDuration={150}><Tooltip><TooltipTrigger asChild><button type="button" className="text-muted-foreground" aria-label="Sobre os modos"><Info size={14}/></button></TooltipTrigger><TooltipContent className="max-w-72 leading-5">“Só o que saiu da banda” mexe apenas nos buckets fora de alvo ± banda, com o mínimo de ordens. “Levar tudo ao alvo” leva todos os buckets exatamente ao alvo, mesmo os que estão dentro da banda.</TooltipContent></Tooltip></TooltipProvider></span><div className="segment" role="group" aria-label="Modo">{modes.map(([value,label])=><Button key={value} type="button" size="sm" variant="ghost" disabled={loading} data-active={mode===value} aria-pressed={mode===value} onClick={()=>{setMode(value);setState({status:'idle'})}}>{label}</Button>)}</div></div>
      <div><span className="goal-main-label">Base</span><div className="segment" role="group" aria-label="Base">{bases.map(([value,label])=><Button key={value} type="button" size="sm" variant="ghost" disabled={loading} data-active={basis===value} aria-pressed={basis===value} onClick={()=>{setBasis(value);setState({status:'idle'})}}>{label}</Button>)}</div></div>
      <Button type="submit" disabled={loading}><Scale/>{loading?'Simulando…':'Simular'}</Button>
    </form>
    {state.status==='loading'&&<SimulationSkeleton kpis={5}/>}
    {state.status==='failure'&&<SimulationFailureCard failure={state.failure} holder={holder}/>}
    {result&&<>
      <div className="mt-8 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground"><span>Objetivo: <strong className="text-foreground">{result.goalName}</strong></span><span>Posição em <strong className="text-foreground">{date(result.asOfDate)}</strong></span><span>Modo: {result.mode==='FULL'?'levar tudo ao alvo':'só o que saiu da banda'}</span><span>Base: {result.basis==='NET'?'líquida':'bruta'}</span></div>
      {idle?<section className="sim-ok" role="status"><CircleCheck/><div><h2 className="section-title">Carteira dentro das bandas — nada a fazer</h2><p>Todos os buckets estão dentro de alvo ± banda.</p></div>{result.mode==='BAND_ONLY'&&<Button variant="outline" disabled={loading} onClick={()=>void run('FULL')}>Simular levando tudo ao alvo</Button>}</section>:<>
        <div className="sim-kpis wide"><div className="kpi-card featured"><div className="kpi-label">Patrimônio</div><div className="kpi-value">{currency(toNumber(result.total))}</div></div><div className="kpi-card"><div className="kpi-label">Total vendido</div><div className="kpi-value">{currency(toNumber(result.totalSold))}</div></div><div className="kpi-card"><div className="kpi-label">Total comprado</div><div className="kpi-value">{currency(toNumber(result.totalBought))}</div></div><div className="kpi-card"><div className="kpi-label">IR estimado</div><div className="kpi-value">{currency(toNumber(result.estimatedTax))}</div></div><div className="kpi-card"><div className="kpi-label">Saldo de caixa</div><div className="kpi-value">{currency(toNumber(result.netCashFlow))}</div><div className="kpi-note">vendas − compras</div></div></div>
        <section className="mt-10"><h2 className="section-title">Vendas</h2>{sells.length===0?<p className="mt-3 text-muted-foreground">Nenhuma venda sugerida.</p>:<div className="sim-orders">{sells.map((order,index)=><OrderCard key={`${order.label}-${index}`} order={order}/>)}</div>}</section>
        <div className="sim-flow"><ArrowDown size={18}/><span>O caixa das vendas financia as compras</span></div>
        <section><h2 className="section-title">Compras</h2>{buys.length===0?<p className="mt-3 text-muted-foreground">Nenhuma compra sugerida.</p>:<div className="sim-orders">{buys.map((order,index)=><OrderCard key={`${order.label}-${index}`} order={order}/>)}</div>}</section>
      </>}
      <BeforeAfter allocation={result.allocation}/>
      {!idle&&result.blocked.length>0&&<Collapsible className="data-surface mt-10"><CollapsibleTrigger asChild><button type="button" className="sim-collapsible-trigger group"><LockKeyhole size={16} className="text-primary"/><span className="section-title">Posições travadas</span><span className="badge-soft">{result.blocked.length}</span><ChevronDown size={16} className="ml-auto transition-transform group-data-[state=open]:rotate-180"/></button></CollapsibleTrigger><CollapsibleContent>
        <p className="px-5 pb-3 text-xs text-muted-foreground">Não entram no rebalanceamento por regra do objetivo (travas ou prejuízo). <Link to="/objetivos" search={{carteira:holder}} className="text-primary underline underline-offset-2">Revisar travas em Objetivos</Link></p>
        <div className="table-scroll"><table className="data-table"><thead><tr><th>Ativo</th><th className="number">Valor</th><th>Motivo</th></tr></thead><tbody>{result.blocked.map(item=><tr key={item.assetId}><td className="whitespace-normal">{item.name}</td><td className="number">{currency(toNumber(item.value))}</td><td className="whitespace-normal">{item.reason}</td></tr>)}</tbody></table></div>
      </CollapsibleContent></Collapsible>}
      <SimulationWarnings warnings={result.warnings}/>
    </>}
    <SimulationDisclaimer>IR estimado a partir do extrato (provisão, custo ou tabela regressiva); confira com sua corretora. Simulação educacional, não é recomendação de investimento.</SimulationDisclaimer>
  </PortfolioShell>;
}
