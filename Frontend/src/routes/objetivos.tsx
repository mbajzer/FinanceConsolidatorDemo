import {createFileRoute} from '@tanstack/react-router';
import {GoalsPage} from '@/components/goals-page';
import {holderSearch} from '@/lib/goals';
import {pageHead} from '@/lib/portfolio';

export const Route=createFileRoute('/objetivos')({validateSearch:holderSearch,head:()=>pageHead('Objetivos','Defina metas de alocação para as carteiras PF e PJ no AnalistaFin.'),component:GoalsRoute});
function GoalsRoute(){const {carteira}=Route.useSearch();return <GoalsPage initialHolder={carteira??'PF'}/>}
