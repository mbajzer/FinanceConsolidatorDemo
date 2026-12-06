import {createFileRoute} from '@tanstack/react-router';
import {ContributionSimulationPage} from '@/components/contribution-simulation';
import {holderSearch} from '@/lib/goals';
import {pageHead} from '@/lib/portfolio';

export const Route=createFileRoute('/simulacao')({validateSearch:holderSearch,head:()=>pageHead('Simular aporte','Simule um aporte para a carteira PF ou PJ no AnalistaFin.'),component:SimulationRoute});
function SimulationRoute(){const {carteira}=Route.useSearch();const navigate=Route.useNavigate();return <ContributionSimulationPage holder={carteira??'PF'} onHolderChange={holder=>void navigate({search:{carteira:holder},replace:true})}/>}
