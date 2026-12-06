import {createFileRoute} from '@tanstack/react-router';
import {Overview} from '@/components/portfolio-overview';
import {pageHead} from '@/lib/portfolio';
export const Route=createFileRoute('/')({head:()=>pageHead('Visão geral','AnalistaFin — visão consolidada do patrimônio, distribuição de ativos e contas.'),component:Overview});
