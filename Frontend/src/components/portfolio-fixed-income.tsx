import {PieChart,Pie,Cell,ResponsiveContainer,Tooltip} from 'recharts';
import {ChevronRight,Landmark} from 'lucide-react';
import {currency,percent,valueFor,weightFor,type Allocation,type Position,type Mode} from '@/lib/portfolio';
import {fixedIncomeAllocations,fixedIncomeCrossTab,rfBucketLabel,rfPercentage} from '@/lib/portfolio-rf';

const chartColors=['var(--chart-1)','var(--chart-2)','var(--chart-3)','var(--chart-4)','var(--chart-5)'];
const color=(code:string,index:number)=>code==='__NAO_CLASSIFICADO__'?'var(--chart-neutral)':chartColors[index%chartColors.length];
export function FixedIncomeAnalysis({allocations,positions,mode,onSelect}:{allocations:Allocation[];positions:Position[];mode:Mode;onSelect:(name:string,code:string)=>void}){
  const {rows,total,chartRows}=fixedIncomeAllocations(allocations,mode);
  const cross=fixedIncomeCrossTab(positions,mode);
  return <>
    <div className="border-b border-border px-6 py-5">
      <div className="flex items-center gap-2 text-xs text-muted-foreground"><Landmark size={15}/>Total em renda fixa</div>
      <strong className="mt-2 block font-display text-2xl text-primary">{currency(total)}</strong>
      <span className="mt-1 block text-xs text-muted-foreground">Valor {mode==='gross'?'bruto':'líquido'}</span>
    </div>
    <div className="allocation-content">
      <div className="donut-wrap">
        <ResponsiveContainer width="100%" height={265}><PieChart><Pie data={chartRows.map(row=>({...row,label:rfBucketLabel(row),value:valueFor(row,mode)}))} dataKey="value" nameKey="label" innerRadius={83} outerRadius={112} paddingAngle={2} stroke="none" onClick={row=>onSelect(row.bucket_name,row.bucket_code)}>{chartRows.map((row,i)=><Cell key={row.bucket_code} fill={color(row.bucket_code,i)}/>)}</Pie><Tooltip formatter={(value:number)=>currency(value)} contentStyle={{background:'var(--card)',borderColor:'var(--border)',borderRadius:6,color:'var(--foreground)'}}/></PieChart></ResponsiveContainer>
        <div className="donut-center"><span className="chart-label">Renda fixa {mode==='gross'?'bruta':'líquida'}</span><strong>{currency(total)}</strong><span className="chart-label">{total>0?'100% da renda fixa':'Sem renda fixa'}</span></div>
      </div>
      <div className="allocation-table table-scroll"><table className="data-table"><thead><tr><th>Indexador</th><th className="number">Valor</th><th className="number">% da renda fixa</th><th className="number">% do patrimônio</th><th className="number">Ativos</th><th/></tr></thead><tbody>{rows.map((row,i)=><tr key={row.bucket_code} className="interactive" tabIndex={0} onClick={()=>onSelect(row.bucket_name,row.bucket_code)} onKeyDown={e=>{if(e.key==='Enter')onSelect(row.bucket_name,row.bucket_code)}}><td><span className="legend-dot" style={{background:color(row.bucket_code,i)}}/>{rfBucketLabel(row)}</td><td className="number font-semibold">{currency(valueFor(row,mode))}</td><td className="number">{percent(rfPercentage(valueFor(row,mode),total))}</td><td className="number">{percent(weightFor(row,mode))}</td><td className="number text-muted-foreground">{row.positions_count}</td><td><ChevronRight size={12} className="text-muted-foreground"/></td></tr>)}</tbody></table>{rows.length===0&&<p className="p-6 text-muted-foreground">Nenhuma distribuição publicada.</p>}</div>
    </div>
    <div className="border-t border-border px-6 py-5"><h3 className="section-title">Renda fixa por classe</h3></div>
    <div className="table-scroll"><table className="data-table"><thead><tr><th>Classe</th>{cross.cols.map(c=><th key={c.code} className="number">{c.label}</th>)}<th className="number">Total</th></tr></thead><tbody>{cross.rows.map(row=><tr key={row.name}><td className="font-semibold">{row.name}</td>{cross.cols.map(c=><td key={c.code} className="number">{currency(row.values[c.code]??0)}</td>)}<td className="number font-semibold">{currency(row.total)}</td></tr>)}</tbody><tfoot><tr className="border-t border-border bg-secondary font-semibold"><td>Total</td>{cross.cols.map(c=><td key={c.code} className="number">{currency(cross.totals[c.code]??0)}</td>)}<td className="number">{currency(cross.total)}</td></tr></tfoot></table>{cross.rows.length===0&&<p className="p-6 text-muted-foreground">Nenhuma posição de renda fixa classificada.</p>}</div>
  </>;
}
