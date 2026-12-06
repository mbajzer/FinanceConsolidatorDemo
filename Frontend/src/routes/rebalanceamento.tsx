import {createFileRoute} from '@tanstack/react-router';
import {RebalanceSimulationPage} from '@/components/rebalance-simulation';
import {holderSearch} from '@/lib/goals';
import {pageHead} from '@/lib/portfolio';

export const Route=createFileRoute('/rebalanceamento')({validateSearch:holderSearch,head:()=>pageHead('Simular rebalanceamento','Simule o rebalanceamento da carteira PF ou PJ no AnalistaFin.'),component:RebalanceRoute});
function RebalanceRoute(){const {carteira}=Route.useSearch();const navigate=Route.useNavigate();return <RebalanceSimulationPage holder={carteira??'PF'} onHolderChange={holder=>void navigate({search:{carteira:holder},replace:true})}/>}
