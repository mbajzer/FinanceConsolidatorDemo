<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Portfolio architecture
- Keep portfolio formatting, ordering, and filtering in browser-safe pure functions so all views share the same rules.
- Keep fixed-income aggregation in a browser-safe portfolio helper and its analysis in a dedicated presentation component so gross/net totals and cross-tab rules stay shared and testable.
- Keep illustrative fixtures test-only; all portfolio screens consume the authenticated shared live-data provider without a demo fallback.
- Only connect the existing external data service through the managed connection flow; live auth and generated database types require that connection.
- Use leaf routes for overview, positions, pending issues, and authentication, with shared portfolio presentation in components.
- Read portfolio data through authenticated TanStack server functions using the generated user-scoped client; paginate SELECT queries with stable ordering and rely exclusively on existing RLS for ownership.
- Keep portfolio routes public with a shared inline sign-in state and fetch private data only from the authenticated provider; never fetch protected data in a public loader.
- Subscribe to identity changes once in the root; key portfolio caches by user identity and discard portfolio data on sign-out.
- Keep goal form defaults, decimal parsing, validation, and RPC payload construction in browser-safe pure helpers; reuse the same schema on client and server so invalid targets cannot be saved.
- Load goal data through authenticated server functions using paginated user-scoped reads; save only through the existing goal RPC so its transactional validation remains authoritative.
