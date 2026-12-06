import {useEffect,useMemo,useState} from 'react';
import {Link,useBlocker} from '@tanstack/react-router';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useServerFn} from '@tanstack/react-start';
import {ArrowRight,Info,LockKeyhole,Plus,Save,Target,X} from 'lucide-react';
import {toast} from 'sonner';
import {Button} from '@/components/ui/button';
import {Checkbox} from '@/components/ui/checkbox';
import {Input} from '@/components/ui/input';
import {Switch} from '@/components/ui/switch';
import {Tabs,TabsList,TabsTrigger} from '@/components/ui/tabs';
import {PortfolioShell} from '@/components/portfolio-shell';
import {usePortfolio} from '@/components/portfolio-data';
import {currency,decimal} from '@/lib/portfolio';
import {getGoalPageData,saveGoal} from '@/lib/goals.functions';
import {distributeRemainder,goalDimensions,goalFormFingerprint,makeGoalForm,parsePtNumber,sumTargets,targetError,validateGoalForm,type EditableTarget,type GoalDimension,type GoalFormState,type HolderType} from '@/lib/goals';

const dimensionLabels:Record<GoalDimension,string>={RF_INDEXER:'Renda fixa por indexador',STRATEGY:'Estratégia'};
const assetTypes=[['PENSION','Previdência'],['CRYPTO','Cripto'],['FUND','Fundos'],['FIXED_INCOME','Renda fixa privada'],['TREASURY','Tesouro'],['STOCK','Ações'],['FII','FIIs'],['ETF','ETFs'],['BDR','BDRs'],['OTHER','Outros']] as const;

function NumberField({label,value,onChange,optional=false,prefix}:{label:string;value:string;onChange:(value:string)=>void;optional?:boolean;prefix?:string}){return <label className="goal-number-field"><span>{label}</span><div className="relative">{prefix&&<span className="absolute left-3 top-2 text-xs text-muted-foreground">{prefix}</span>}<Input inputMode="decimal" value={value} maxLength={14} className={prefix?'pl-9':''} placeholder={optional?'Opcional':'0,00'} onChange={event=>onChange(event.target.value)}/></div></label>}

export function GoalsPage({initialHolder='PF'}:{initialHolder?:HolderType}){
  const {user}=usePortfolio();
  const [holder,setHolder]=useState<HolderType>(initialHolder);
  const fetchGoal=useServerFn(getGoalPageData);
  const persistGoal=useServerFn(saveGoal);
  const queryClient=useQueryClient();
  const query=useQuery({queryKey:['goal-page',user?.id,holder],queryFn:()=>fetchGoal({data:holder}),enabled:!!user,retry:false,refetchOnWindowFocus:false});
  const [form,setForm]=useState<GoalFormState|null>(null);
  const [baseline,setBaseline]=useState('');
  const [newPattern,setNewPattern]=useState('');
  const [drafts,setDrafts]=useState<Partial<Record<HolderType,{form:GoalFormState;baseline:string}>>>({});
  const [saving,setSaving]=useState(false);
  const [distributionBucket,setDistributionBucket]=useState<Record<GoalDimension,string>>({RF_INDEXER:'',STRATEGY:''});
  useEffect(()=>{
    if(!query.data)return;
    const draft=drafts[holder];
    const next=draft?.form??makeGoalForm(query.data,holder);
    setForm(next);setBaseline(draft?.baseline??goalFormFingerprint(next));
    setDistributionBucket({RF_INDEXER:query.data.buckets.find(bucket=>bucket.dimension==='RF_INDEXER')?.code??'',STRATEGY:query.data.buckets.find(bucket=>bucket.dimension==='STRATEGY')?.code??''});
  },[query.data,holder]);
  const dirty=form!==null&&baseline!==''&&goalFormFingerprint(form)!==baseline;
  const anyDirty=dirty||Object.values(drafts).some(draft=>draft&&goalFormFingerprint(draft.form)!==draft.baseline);
  useBlocker({shouldBlockFn:()=>anyDirty&&!window.confirm('Há alterações não salvas. Deseja sair mesmo assim?'),enableBeforeUnload:anyDirty});
  const errors=useMemo(()=>form?.targets.map(targetError)??[],[form?.targets]);
  const validation=form?validateGoalForm(form,holder):null;
  const valid=validation?.success===true;
  if(query.error)return <PortfolioShell><div role="alert" className="py-20 text-center"><h1 className="page-title">Não foi possível carregar os objetivos</h1><p className="my-5 text-muted-foreground">{query.error.message}</p><Button onClick={()=>void query.refetch()}>Tentar novamente</Button></div></PortfolioShell>;
  if(query.isPending||!query.data||!form)return <PortfolioShell><div role="status" className="py-20 text-center text-muted-foreground">Carregando objetivos…</div></PortfolioShell>;
  const data=query.data;
  const switchHolder=(value:string)=>{
    if(value!=='PF'&&value!=='PJ')return;
    setDrafts(current=>({...current,[holder]:{form,baseline}}));
    setForm(null);setNewPattern('');setHolder(value);
  };
  const updateTarget=(index:number,patch:Partial<EditableTarget>)=>setForm(current=>current?{...current,targets:current.targets.map((target,targetIndex)=>targetIndex===index?{...target,...patch}:target)}:current);
  const distribute=(dimension:GoalDimension)=>setForm(current=>current?{...current,targets:distributeRemainder(current.targets,dimension,distributionBucket[dimension])}:current);
  const addPattern=()=>{
    const value=newPattern.trim();
    if(!value||form.lockedNamePatterns.includes(value)||form.lockedNamePatterns.length>=50)return;
    setForm({...form,lockedNamePatterns:[...form.lockedNamePatterns,value]});setNewPattern('');
  };
  const submit=async()=>{
    if(!validation?.success)return;
    setSaving(true);
    try{
      await persistGoal({data:validation.data});
      toast.success('Objetivo salvo');
      setDrafts(current=>{const next={...current};delete next[holder];return next});
      setBaseline(goalFormFingerprint(form));
      await queryClient.invalidateQueries({queryKey:['goal-page',user?.id,holder]});
    }catch(error){toast.error(error instanceof Error?error.message:'Não foi possível salvar o objetivo')}
    finally{setSaving(false)}
  };
  return <PortfolioShell><div className="flex flex-wrap items-start justify-between gap-4"><div><h1 className="page-title flex items-center gap-3"><Target className="text-primary"/>Objetivos</h1><p className="page-subtitle">Defina a alocação-alvo de cada carteira.</p></div><Tabs value={holder} onValueChange={switchHolder}><TabsList><TabsTrigger disabled={saving} value="PF">PF</TabsTrigger><TabsTrigger disabled={saving} value="PJ">PJ</TabsTrigger></TabsList></Tabs></div>
    {!data.goal&&<div className="warning-banner mt-6"><Info size={17}/><p>Esta carteira ainda não tem objetivo</p></div>}
    <fieldset disabled={saving} className="contents"><section className="goal-section"><label className="goal-main-label" htmlFor="goal-name">Nome do objetivo</label><Input id="goal-name" value={form.name} maxLength={100} onChange={event=>setForm({...form,name:event.target.value})}/></section>
    <div className="goal-dimension-grid">{goalDimensions.map(dimension=>{const rows=form.targets.filter(target=>target.dimension===dimension);const total=sumTargets(form.targets,dimension);const difference=100-total;return <section className={`goal-dimension ${form.enabled[dimension]?'':'disabled'}`} key={dimension}><header><div><h2>{dimensionLabels[dimension]}</h2><p>{rows.length} buckets disponíveis</p></div><label className="goal-switch"><span>Usar esta dimensão</span><Switch checked={form.enabled[dimension]} onCheckedChange={checked=>setForm({...form,enabled:{...form.enabled,[dimension]:checked}})}/></label></header>{dimension==='RF_INDEXER'&&<div className="goal-tip"><Info size={15}/><span>FORA_RF representa o que não é renda fixa (ações, FIIs, cripto…) e também precisa de alvo para a soma fechar 100%.</span></div>}<div className="goal-buckets">{rows.map(row=>{const index=form.targets.indexOf(row);const current=data.allocations.find(allocation=>allocation.dimension===dimension&&allocation.bucket_code===row.bucket_code);const currentPct=current?.weight_pct_gross??0;const targetPct=parsePtNumber(row.target)??0;const error=errors[index];return <div className="goal-bucket" key={row.bucket_code}><div className="goal-bucket-head"><div><strong>{data.buckets.find(bucket=>bucket.dimension===dimension&&bucket.code===row.bucket_code)?.name??row.bucket_code}</strong><span>{row.bucket_code}</span></div><div className="goal-current"><span>% atual</span><strong>{decimal(currentPct)}%</strong><small>{currency(current?.gross_value??0)}</small></div><NumberField label="Alvo %" value={row.target} onChange={value=>updateTarget(index,{target:value})}/></div><div className="goal-bars" aria-label={`Atual ${decimal(currentPct)}%, alvo ${decimal(targetPct)}%`}><span className="current" style={{width:`${Math.min(100,Math.max(0,currentPct))}%`}}/><span className="target" style={{left:`${Math.min(100,Math.max(0,targetPct))}%`}}/></div><Button type="button" size="sm" variant="ghost" className="goal-band-toggle" onClick={()=>updateTarget(index,{bandOpen:!row.bandOpen})}>{row.bandOpen?'Ocultar banda':'Banda personalizada'}</Button>{row.bandOpen&&<div className="goal-band-fields"><NumberField label="Mín %" optional value={row.min} onChange={value=>updateTarget(index,{min:value})}/><NumberField label="Máx %" optional value={row.max} onChange={value=>updateTarget(index,{max:value})}/></div>}{error&&<p className="goal-error">{error}</p>}</div>})}</div><footer><div><strong className={Math.abs(difference)<=0.010000001?'text-success':'text-destructive'}>Soma: {decimal(total)}%</strong>{Math.abs(difference)>0.010000001&&<span className="text-destructive">{difference>0?`faltam ${decimal(difference)}%`:`sobram ${decimal(Math.abs(difference))}%`}</span>}</div><div className="goal-distribute"><select aria-label={`Bucket para distribuir em ${dimensionLabels[dimension]}`} value={distributionBucket[dimension]} onChange={event=>setDistributionBucket({...distributionBucket,[dimension]:event.target.value})}>{rows.map(row=><option key={row.bucket_code} value={row.bucket_code}>{data.buckets.find(bucket=>bucket.dimension===dimension&&bucket.code===row.bucket_code)?.name??row.bucket_code}</option>)}</select><Button type="button" size="sm" variant="outline" onClick={()=>distribute(dimension)}>Distribuir o restante</Button></div></footer></section>})}</div>
    <section className="goal-section"><h2 className="section-title">Parâmetros</h2><div className="goal-parameters"><div><NumberField label="Banda de rebalanceamento (p.p.)" value={form.bandPct} onChange={value=>setForm({...form,bandPct:value})}/><p>O rebalanceamento só age quando um bucket sai de alvo ± banda.</p></div><div><NumberField label="Ordem mínima" prefix="R$" value={form.minOrderAmount} onChange={value=>setForm({...form,minOrderAmount:value})}/><p>Sugestões menores que isso são descartadas.</p></div><label className="goal-loss-switch"><Switch checked={form.allowLossSales} onCheckedChange={checked=>setForm({...form,allowLossSales:checked})}/><span><strong>Permitir vender com prejuízo</strong><small>Desligado por padrão</small></span></label></div></section>
    <section className="goal-section"><div className="flex items-center gap-2"><LockKeyhole size={18} className="text-primary"/><h2 className="section-title">Travas de venda</h2></div><div className="goal-locks">{assetTypes.map(([value,label])=><label key={value}><Checkbox checked={form.lockedAssetTypes.includes(value)} onCheckedChange={checked=>setForm({...form,lockedAssetTypes:checked?[...form.lockedAssetTypes,value]:form.lockedAssetTypes.filter(type=>type!==value)})}/><span>{label}</span></label>)}</div><div className="goal-tags"><label className="goal-main-label" htmlFor="locked-pattern">Trechos do nome travados</label><div className="flex gap-2"><Input id="locked-pattern" value={newPattern} maxLength={100} placeholder="Ex.: FMP" onChange={event=>setNewPattern(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();addPattern()}}}/><Button type="button" variant="outline" aria-label="Adicionar trecho" onClick={addPattern}><Plus/></Button></div><div className="goal-tag-list">{form.lockedNamePatterns.map(pattern=><span key={pattern}>{pattern}<Button type="button" variant="ghost" size="icon" aria-label={`Remover ${pattern}`} onClick={()=>setForm({...form,lockedNamePatterns:form.lockedNamePatterns.filter(item=>item!==pattern)})}><X/></Button></span>)}</div><p>Ativos cujo nome contém o trecho nunca são vendidos.</p></div></section>
    </fieldset><div className="goal-actions">{!valid&&validation&&!validation.success&&<p role="alert" className="text-sm text-destructive">{validation.error.issues[0]?.message}</p>}<Button asChild variant="outline"><Link to="/simulacao" search={{carteira:holder}}>Simular aporte<ArrowRight/></Link></Button><Button disabled={!valid||saving} onClick={()=>void submit()}><Save/>{saving?'Salvando…':'Salvar objetivo'}</Button></div>
  </PortfolioShell>;
}