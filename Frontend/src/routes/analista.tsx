import {createFileRoute} from '@tanstack/react-router';
import {Bot} from 'lucide-react';
import {AnalystChat} from '@/components/analyst-chat';
import {PortfolioShell} from '@/components/portfolio-shell';
import {pageHead} from '@/lib/portfolio';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const conversationSearch=(search:Record<string,unknown>):{conversa?:string}=>typeof search['conversa']==='string'&&UUID.test(search['conversa'])?{conversa:search['conversa']}:{};

export const Route=createFileRoute('/analista')({validateSearch:conversationSearch,head:()=>pageHead('Analista IA','Converse com um analista financeiro de IA sobre a sua carteira consolidada no AnalistaFin.'),component:AnalystPage});
function AnalystPage(){
  const {conversa}=Route.useSearch();
  const navigate=Route.useNavigate();
  return <PortfolioShell><div><h1 className="page-title flex items-center gap-3"><Bot className="text-primary"/>Analista IA</h1><p className="page-subtitle">Tire dúvidas sobre a sua carteira com um analista de IA que lê a sua posição consolidada.</p></div><div className="mt-6"><AnalystChat activeId={conversa??null} onActiveChange={id=>void navigate({search:id?{conversa:id}:{}})}/></div></PortfolioShell>;
}
