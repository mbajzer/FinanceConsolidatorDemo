import type {ReactNode} from 'react';
import {Link} from '@tanstack/react-router';
import {ArrowRight,Info,PackageOpen,Target,TriangleAlert} from 'lucide-react';
import {Button} from '@/components/ui/button';
import {Skeleton} from '@/components/ui/skeleton';
import {Tooltip,TooltipContent,TooltipProvider,TooltipTrigger} from '@/components/ui/tooltip';
import {currency,decimal} from '@/lib/portfolio';
import type {HolderType} from '@/lib/goals';
import {allocationScale,allocationTitle,isIlliquidNote,liquidityLabel,statusLabels,toNumber,type SimulationAllocation,type SimulationFailure,type SimulationOrder} from '@/lib/simulation';

const pct=(value:string)=>`${decimal(Number(value))}%`;
const money=(value:string)=>currency(toNumber(value));

export function SimulationFailureCard({failure,holder}:{failure:Exclude<SimulationFailure,{kind:'OTHER'}>;holder:HolderType}){
  if(failure.kind==='GOAL_NOT_DEFINED')return <section className="sim-empty" role="alert"><Target className="text-primary"/><div><h2 className="section-title">Defina o objetivo desta carteira</h2><p>A simulação usa os alvos da carteira {holder}, que ainda não foram definidos.</p></div><Button asChild><Link to="/objetivos" search={{carteira:holder}}>Ir para Objetivos<ArrowRight/></Link></Button></section>;
  return <section className="sim-empty" role="alert"><PackageOpen className="text-muted-foreground"/><div><h2 className="section-title">Esta carteira não tem posições importadas</h2><p>Importe os extratos da carteira {holder} para simular.</p></div></section>;
}

export function SimulationWarnings({warnings}:{warnings:string[]}){
  if(warnings.length===0)return null;
  return <div className="warning-banner mt-6" role="status"><TriangleAlert size={17}/><ul className="space-y-1">{warnings.map(warning=><li key={warning}>{warning}</li>)}</ul></div>;
}

export function SimulationSkeleton({kpis=3}:{kpis?:number}){
  return <div role="status" aria-label="Simulando…" className="mt-8 space-y-6"><div className={`sim-kpis ${kpis>3?'wide':''}`}>{Array.from({length:kpis},(_,index)=>index).map(index=><Skeleton key={index} className="h-24"/>)}</div><Skeleton className="h-6 w-48"/>{[0,1].map(index=><Skeleton key={index} className="h-40"/>)}<Skeleton className="h-64"/></div>;
}

export function OrderCard({order}:{order:SimulationOrder}){
  return <article className="sim-order">
    <header><div className="min-w-0"><h3>{order.label}</h3><div className="mt-2 flex flex-wrap gap-1.5">{Object.entries(order.buckets).map(([dimension,bucket])=><span key={dimension} className="badge-soft" title={allocationTitle(dimension)}>{bucket.name}</span>)}{order.virtual&&<span className="badge-soft warning">Sem ativo na carteira — escolha um produto</span>}</div></div><strong className="sim-order-amount">{money(order.amount)}</strong></header>
    {order.rationale&&<p className="sim-rationale">{order.rationale}</p>}
    {!order.virtual&&order.side==='BUY'&&<div className="sim-candidates"><h4>Onde aportar</h4><p>Ativos que já estão na sua carteira nesta combinação, listados para facilitar a escolha — não é recomendação de produto.</p>{order.buyCandidates.length===0?<p className="mt-2">Nenhum ativo listado.</p>:<div className="table-scroll"><table className="data-table"><thead><tr><th>Ativo</th><th className="number">Valor atual</th><th className="number">Liquidez</th></tr></thead><tbody>{order.buyCandidates.map(candidate=><tr key={candidate.assetId}><td className="whitespace-normal">{candidate.name}</td><td className="number">{money(candidate.currentValue)}</td><td className="number">{liquidityLabel(candidate.liquidityDays)}</td></tr>)}</tbody></table></div>}</div>}
    {order.side==='SELL'&&order.sells.length>0&&<SellsTable sells={order.sells}/>}
  </article>;
}

function SellsTable({sells}:{sells:SimulationOrder['sells']}){
  return <div className="sim-candidates"><h4>De onde tirar</h4><p>Na ordem sugerida de venda.</p><div className="table-scroll"><TooltipProvider delayDuration={150}><table className="data-table"><thead><tr><th>Ativo</th><th className="number">Valor</th><th className="number">IR estimado</th><th>Base do IR</th></tr></thead><tbody>{sells.map(sell=><tr key={sell.assetId}>
    <td className="whitespace-normal"><div>{sell.name}</div>{sell.notes.length>0&&<div className="mt-1.5 flex flex-wrap gap-1">{sell.notes.map(note=><span key={note} className={`badge-soft ${isIlliquidNote(note)?'warning':''}`}>{note}</span>)}</div>}</td>
    <td className="number">{money(sell.amount)}</td>
    <td className="number">{sell.estimatedTax===null?<Tooltip><TooltipTrigger asChild><span tabIndex={0} className="cursor-help underline decoration-dotted underline-offset-2">não estimável</span></TooltipTrigger><TooltipContent className="max-w-64">{sell.taxBasis??'O extrato não informa custo nem provisão de IR.'}</TooltipContent></Tooltip>:money(sell.estimatedTax)}</td>
    <td className="whitespace-normal text-[11px] text-muted-foreground">{sell.taxBasis??'—'}</td>
  </tr>)}</tbody></table></TooltipProvider></div></div>;
}

function BucketBars({bucket,scale}:{bucket:SimulationAllocation['buckets'][number];scale:number}){
  const at=(value:string)=>`${Math.min(100,Math.max(0,Number(value)/scale*100))}%`;
  const bandLeft=Math.min(100,Math.max(0,Number(bucket.bandMin)/scale*100));
  const bandRight=Math.min(100,Math.max(0,Number(bucket.bandMax)/scale*100));
  return <div className="sim-bucket">
    <div className="sim-bucket-name"><span>{bucket.name}</span><small>{pct(bucket.currentPct)} → {pct(bucket.afterPct)} · alvo {pct(bucket.targetPct)}</small></div>
    <div className="sim-track" role="img" aria-label={`${bucket.name}: atual ${pct(bucket.currentPct)}, depois ${pct(bucket.afterPct)}, alvo ${pct(bucket.targetPct)}, banda de ${pct(bucket.bandMin)} a ${pct(bucket.bandMax)}`}>
      <span className="sim-band" style={{left:`${bandLeft}%`,width:`${Math.max(0,bandRight-bandLeft)}%`}} title={`Banda: ${pct(bucket.bandMin)} a ${pct(bucket.bandMax)}`}/>
      <span className="sim-bar current" style={{width:at(bucket.currentPct)}} title={`Atual: ${pct(bucket.currentPct)} (${money(bucket.currentValue)})`}/>
      <span className="sim-bar after" style={{width:at(bucket.afterPct)}} title={`Depois: ${pct(bucket.afterPct)} (${money(bucket.afterValue)})`}/>
      <span className="sim-target" style={{left:at(bucket.targetPct)}} title={`Alvo: ${pct(bucket.targetPct)}`}/>
    </div>
  </div>;
}

export function BeforeAfter({allocation}:{allocation:SimulationAllocation[]}){
  if(allocation.length===0)return null;
  return <section className="mt-10"><div className="section-heading"><h2 className="section-title">Antes × depois</h2><div className="sim-legend" aria-label="Legenda"><span><i className="current"/>Atual</span><span><i className="after"/>Depois</span><span><i className="target"/>Alvo</span><span><i className="band"/>Banda</span></div></div>
    <div className="space-y-6">{allocation.map(group=>{const scale=allocationScale(group.buckets);return <div className="data-surface" key={group.dimension}>
      <h3 className="sim-group-title">{allocationTitle(group.dimension)}</h3>
      <div className="sim-bars">{group.buckets.map(bucket=><BucketBars key={bucket.code} bucket={bucket} scale={scale}/>)}<div className="sim-axis"><span>0%</span><span>{scale}%</span></div></div>
      <div className="table-scroll"><table className="data-table"><thead><tr><th>Bucket</th><th className="number">Atual %</th><th className="number">Depois %</th><th className="number">Alvo %</th><th className="number">Valor atual</th><th className="number">Valor depois</th><th>Status atual</th></tr></thead><tbody>{group.buckets.map(bucket=><tr key={bucket.code}><td>{bucket.name}</td><td className="number">{pct(bucket.currentPct)}</td><td className="number">{pct(bucket.afterPct)}</td><td className="number">{pct(bucket.targetPct)}</td><td className="number">{money(bucket.currentValue)}</td><td className="number">{money(bucket.afterValue)}</td><td><span className={`badge-soft ${bucket.status==='WITHIN'?'success':'warning'}`}>{statusLabels[bucket.status]}</span></td></tr>)}</tbody></table></div>
    </div>})}</div>
  </section>;
}

export function SimulationDisclaimer({children,action}:{children:string;action?:ReactNode}){
  return <div className="sim-footer"><p className="flex items-start gap-2"><Info size={14} className="mt-0.5 shrink-0"/>{children}</p>{action}</div>;
}
