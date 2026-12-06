import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import type { User } from '@supabase/supabase-js';
import {supabase} from '@/integrations/supabase/client';
import {Toaster} from '@/components/ui/sonner';
import {LivePortfolioProvider} from '@/components/portfolio-data';

import appCss from "../styles.css?url";
import { PortfolioProvider } from "@/components/portfolio-shell";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "AnalistaFin — Carteira Consolidada" },
      { name: "description", content: "Visualize seu patrimônio consolidado, ativos e contas." },
      
      { property: "og:title", content: "AnalistaFin — Carteira Consolidada" },
      { property: "og:description", content: "Visualize seu patrimônio consolidado, ativos e contas." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      
    ],
    links: [
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@400;500;600;700;800&display=swap" },
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router=useRouter();
  const [user,setUser]=useState<User|null>(null);
  const [authLoading,setAuthLoading]=useState(true);
  useEffect(()=>{
    let active=true;
    void supabase.auth.getSession().then(({data})=>{if(active){setUser(data.session?.user??null);setAuthLoading(false)}}).catch(()=>{if(active)setAuthLoading(false)});
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
      if(!['SIGNED_IN','SIGNED_OUT','USER_UPDATED'].includes(event))return;
      setUser(session?.user??null);setAuthLoading(false);
      if(event==='SIGNED_OUT'){for(const key of ['portfolio','portfolio-allocations','goal-page','analyst-conversations','analyst-messages'])queryClient.removeQueries({queryKey:[key]});}
      void router.invalidate();
      if(event!=='SIGNED_OUT')void queryClient.invalidateQueries({queryKey:['portfolio']});
    });
    return ()=>{active=false;subscription.unsubscribe()};
  },[queryClient,router]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <PortfolioProvider><Outlet /></PortfolioProvider> breaks all child routes. */}
      <LivePortfolioProvider user={user} authLoading={authLoading}><PortfolioProvider><Outlet /><Toaster toastOptions={{classNames:{error:"text-destructive border-destructive",success:"text-success border-success"}}}/></PortfolioProvider></LivePortfolioProvider>
    </QueryClientProvider>
  );
}
