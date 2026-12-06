export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      accounts: {
        Row: {
          account_ref: string | null
          created_at: string
          holder_type: Database["public"]["Enums"]["holder_type"]
          id: string
          institution_id: string
          label: string
          user_id: string
        }
        Insert: {
          account_ref?: string | null
          created_at?: string
          holder_type?: Database["public"]["Enums"]["holder_type"]
          id?: string
          institution_id: string
          label: string
          user_id: string
        }
        Update: {
          account_ref?: string | null
          created_at?: string
          holder_type?: Database["public"]["Enums"]["holder_type"]
          id?: string
          institution_id?: string
          label?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "accounts_institution_id_institutions_id_fk"
            columns: ["institution_id"]
            isOneToOne: false
            referencedRelation: "institutions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "accounts_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      allocation_buckets: {
        Row: {
          code: string
          dimension: Database["public"]["Enums"]["allocation_dim"]
          id: string
          name: string
          parent_id: string | null
          sort_order: number
          user_id: string | null
        }
        Insert: {
          code: string
          dimension: Database["public"]["Enums"]["allocation_dim"]
          id?: string
          name: string
          parent_id?: string | null
          sort_order?: number
          user_id?: string | null
        }
        Update: {
          code?: string
          dimension?: Database["public"]["Enums"]["allocation_dim"]
          id?: string
          name?: string
          parent_id?: string | null
          sort_order?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "allocation_buckets_parent_fk"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "allocation_buckets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "allocation_buckets_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      analyst_conversations: {
        Row: {
          created_at: string
          id: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "analyst_conversations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      analyst_messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string
          id: number
          role: string
          truncated: boolean
          user_id: string
        }
        Insert: {
          content: string
          conversation_id: string
          created_at?: string
          id?: never
          role: string
          truncated?: boolean
          user_id?: string
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string
          id?: never
          role?: string
          truncated?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "analyst_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "analyst_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "analyst_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_classifications: {
        Row: {
          asset_id: string
          bucket_id: string
          dimension: Database["public"]["Enums"]["allocation_dim"]
          id: string
          user_id: string | null
        }
        Insert: {
          asset_id: string
          bucket_id: string
          dimension: Database["public"]["Enums"]["allocation_dim"]
          id?: string
          user_id?: string | null
        }
        Update: {
          asset_id?: string
          bucket_id?: string
          dimension?: Database["public"]["Enums"]["allocation_dim"]
          id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "asset_classifications_asset_id_assets_id_fk"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_classifications_bucket_dim_fk"
            columns: ["bucket_id", "dimension"]
            isOneToOne: false
            referencedRelation: "allocation_buckets"
            referencedColumns: ["id", "dimension"]
          },
          {
            foreignKeyName: "asset_classifications_bucket_id_allocation_buckets_id_fk"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "allocation_buckets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "asset_classifications_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_fixed_income: {
        Row: {
          asset_id: string
          fgc_covered: boolean
          grace_date: string | null
          indexer: Database["public"]["Enums"]["fi_indexer"] | null
          issue_date: string | null
          issuer: string | null
          maturity_date: string | null
          rate: number | null
          rate_type: Database["public"]["Enums"]["fi_rate_type"] | null
          tax_exempt: boolean | null
        }
        Insert: {
          asset_id: string
          fgc_covered?: boolean
          grace_date?: string | null
          indexer?: Database["public"]["Enums"]["fi_indexer"] | null
          issue_date?: string | null
          issuer?: string | null
          maturity_date?: string | null
          rate?: number | null
          rate_type?: Database["public"]["Enums"]["fi_rate_type"] | null
          tax_exempt?: boolean | null
        }
        Update: {
          asset_id?: string
          fgc_covered?: boolean
          grace_date?: string | null
          indexer?: Database["public"]["Enums"]["fi_indexer"] | null
          issue_date?: string | null
          issuer?: string | null
          maturity_date?: string | null
          rate?: number | null
          rate_type?: Database["public"]["Enums"]["fi_rate_type"] | null
          tax_exempt?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "asset_fixed_income_asset_id_assets_id_fk"
            columns: ["asset_id"]
            isOneToOne: true
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      asset_prices: {
        Row: {
          asset_id: string
          price: number
          price_date: string
          source: string
        }
        Insert: {
          asset_id: string
          price: number
          price_date: string
          source: string
        }
        Update: {
          asset_id?: string
          price?: number
          price_date?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "asset_prices_asset_id_assets_id_fk"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
        ]
      }
      assets: {
        Row: {
          asset_type: Database["public"]["Enums"]["asset_type"]
          cnpj: string | null
          created_at: string
          currency: string
          id: string
          identity_key: string
          isin: string | null
          liquidity_days: number | null
          metadata: Json
          name: string
          risk_level: number | null
          ticker: string | null
        }
        Insert: {
          asset_type: Database["public"]["Enums"]["asset_type"]
          cnpj?: string | null
          created_at?: string
          currency?: string
          id?: string
          identity_key: string
          isin?: string | null
          liquidity_days?: number | null
          metadata?: Json
          name: string
          risk_level?: number | null
          ticker?: string | null
        }
        Update: {
          asset_type?: Database["public"]["Enums"]["asset_type"]
          cnpj?: string | null
          created_at?: string
          currency?: string
          id?: string
          identity_key?: string
          isin?: string | null
          liquidity_days?: number | null
          metadata?: Json
          name?: string
          risk_level?: number | null
          ticker?: string | null
        }
        Relationships: []
      }
      fx_rates: {
        Row: {
          base: string
          quote: string
          rate: number
          rate_date: string
        }
        Insert: {
          base: string
          quote: string
          rate: number
          rate_date: string
        }
        Update: {
          base?: string
          quote?: string
          rate?: number
          rate_date?: string
        }
        Relationships: []
      }
      goal_target_allocations: {
        Row: {
          bucket_id: string
          dimension: Database["public"]["Enums"]["allocation_dim"]
          goal_id: string
          id: string
          max_pct: number | null
          min_pct: number | null
          target_pct: number
        }
        Insert: {
          bucket_id: string
          dimension: Database["public"]["Enums"]["allocation_dim"]
          goal_id: string
          id?: string
          max_pct?: number | null
          min_pct?: number | null
          target_pct: number
        }
        Update: {
          bucket_id?: string
          dimension?: Database["public"]["Enums"]["allocation_dim"]
          goal_id?: string
          id?: string
          max_pct?: number | null
          min_pct?: number | null
          target_pct?: number
        }
        Relationships: [
          {
            foreignKeyName: "goal_target_allocations_bucket_id_allocation_buckets_id_fk"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "allocation_buckets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "goal_target_allocations_goal_id_goals_id_fk"
            columns: ["goal_id"]
            isOneToOne: false
            referencedRelation: "goals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gta_bucket_dim_fk"
            columns: ["bucket_id", "dimension"]
            isOneToOne: false
            referencedRelation: "allocation_buckets"
            referencedColumns: ["id", "dimension"]
          },
        ]
      }
      goals: {
        Row: {
          constraints: Json
          created_at: string
          description: string | null
          holder_type: Database["public"]["Enums"]["holder_type"]
          id: string
          is_active: boolean
          liquidity_horizon_days: number
          min_liquidity_amount: number | null
          min_order_amount: number
          name: string
          rebalance_band_pct: number
          risk_profile: string | null
          target_amount: number | null
          target_date: string | null
          user_id: string
        }
        Insert: {
          constraints?: Json
          created_at?: string
          description?: string | null
          holder_type?: Database["public"]["Enums"]["holder_type"]
          id?: string
          is_active?: boolean
          liquidity_horizon_days?: number
          min_liquidity_amount?: number | null
          min_order_amount?: number
          name: string
          rebalance_band_pct?: number
          risk_profile?: string | null
          target_amount?: number | null
          target_date?: string | null
          user_id: string
        }
        Update: {
          constraints?: Json
          created_at?: string
          description?: string | null
          holder_type?: Database["public"]["Enums"]["holder_type"]
          id?: string
          is_active?: boolean
          liquidity_horizon_days?: number
          min_liquidity_amount?: number | null
          min_order_amount?: number
          name?: string
          rebalance_band_pct?: number
          risk_profile?: string | null
          target_amount?: number | null
          target_date?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "goals_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      institutions: {
        Row: {
          cnpj: string | null
          id: string
          kind: Database["public"]["Enums"]["institution_kind"]
          name: string
          parser_key: string | null
        }
        Insert: {
          cnpj?: string | null
          id?: string
          kind: Database["public"]["Enums"]["institution_kind"]
          name: string
          parser_key?: string | null
        }
        Update: {
          cnpj?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["institution_kind"]
          name?: string
          parser_key?: string | null
        }
        Relationships: []
      }
      portfolio_accounts: {
        Row: {
          account_id: string
          as_of_date: string
          gross_value: number
          holder_type: Database["public"]["Enums"]["holder_type"]
          institution: string
          label: string
          lag_days: number
          user_id: string
        }
        Insert: {
          account_id: string
          as_of_date: string
          gross_value: number
          holder_type: Database["public"]["Enums"]["holder_type"]
          institution: string
          label: string
          lag_days: number
          user_id: string
        }
        Update: {
          account_id?: string
          as_of_date?: string
          gross_value?: number
          holder_type?: Database["public"]["Enums"]["holder_type"]
          institution?: string
          label?: string
          lag_days?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_accounts_account_id_accounts_id_fk"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portfolio_accounts_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_allocations: {
        Row: {
          assets_count: number
          bucket_code: string
          bucket_name: string
          dimension: Database["public"]["Enums"]["allocation_dim"]
          gross_value: number
          net_value: number
          scope: string
          sort_order: number
          user_id: string
          weight_pct_gross: number
          weight_pct_net: number
        }
        Insert: {
          assets_count: number
          bucket_code: string
          bucket_name: string
          dimension: Database["public"]["Enums"]["allocation_dim"]
          gross_value: number
          net_value: number
          scope?: string
          sort_order: number
          user_id: string
          weight_pct_gross: number
          weight_pct_net: number
        }
        Update: {
          assets_count?: number
          bucket_code?: string
          bucket_name?: string
          dimension?: Database["public"]["Enums"]["allocation_dim"]
          gross_value?: number
          net_value?: number
          scope?: string
          sort_order?: number
          user_id?: string
          weight_pct_gross?: number
          weight_pct_net?: number
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_allocations_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_holdings: {
        Row: {
          as_of_date: string
          asset_id: string
          asset_type: Database["public"]["Enums"]["asset_type"]
          buckets: Json
          cost_basis: number | null
          currency: string
          gross_value: number
          holder_type: Database["public"]["Enums"]["holder_type"]
          issue_date: string | null
          liquidity_days: number | null
          maturity_date: string | null
          name: string
          net_value: number
          quantity: number | null
          tax_exempt: boolean | null
          ticker: string | null
          user_id: string
        }
        Insert: {
          as_of_date: string
          asset_id: string
          asset_type: Database["public"]["Enums"]["asset_type"]
          buckets?: Json
          cost_basis?: number | null
          currency?: string
          gross_value: number
          holder_type: Database["public"]["Enums"]["holder_type"]
          issue_date?: string | null
          liquidity_days?: number | null
          maturity_date?: string | null
          name: string
          net_value: number
          quantity?: number | null
          tax_exempt?: boolean | null
          ticker?: string | null
          user_id: string
        }
        Update: {
          as_of_date?: string
          asset_id?: string
          asset_type?: Database["public"]["Enums"]["asset_type"]
          buckets?: Json
          cost_basis?: number | null
          currency?: string
          gross_value?: number
          holder_type?: Database["public"]["Enums"]["holder_type"]
          issue_date?: string | null
          liquidity_days?: number | null
          maturity_date?: string | null
          name?: string
          net_value?: number
          quantity?: number | null
          tax_exempt?: boolean | null
          ticker?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_holdings_asset_id_assets_id_fk"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portfolio_holdings_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_pending: {
        Row: {
          asset_id: string
          asset_label: string
          confidence: string | null
          dimension: Database["public"]["Enums"]["allocation_dim"] | null
          gross_value: number
          id: string
          kind: string
          source: string | null
          suggestion: string | null
          user_id: string
        }
        Insert: {
          asset_id: string
          asset_label: string
          confidence?: string | null
          dimension?: Database["public"]["Enums"]["allocation_dim"] | null
          gross_value: number
          id?: string
          kind: string
          source?: string | null
          suggestion?: string | null
          user_id: string
        }
        Update: {
          asset_id?: string
          asset_label?: string
          confidence?: string | null
          dimension?: Database["public"]["Enums"]["allocation_dim"] | null
          gross_value?: number
          id?: string
          kind?: string
          source?: string | null
          suggestion?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_pending_asset_id_assets_id_fk"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portfolio_pending_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_positions: {
        Row: {
          accounts: Json
          asset_class_code: string | null
          asset_class_name: string | null
          asset_id: string
          asset_type: Database["public"]["Enums"]["asset_type"]
          cost_basis: number | null
          currency_code: string | null
          currency_name: string | null
          geography_code: string | null
          geography_name: string | null
          gross_value: number
          holder_types: Json
          indexer: Database["public"]["Enums"]["fi_indexer"] | null
          issuer: string | null
          liquidity_code: string | null
          liquidity_days: number | null
          liquidity_name: string | null
          maturity_date: string | null
          name: string
          net_value: number
          quantity: number | null
          rate: number | null
          rate_type: Database["public"]["Enums"]["fi_rate_type"] | null
          rf_indexer_code: string | null
          rf_indexer_name: string | null
          strategy_code: string | null
          strategy_name: string | null
          tax_exempt: boolean | null
          ticker: string | null
          user_id: string
          weight_pct: number
        }
        Insert: {
          accounts?: Json
          asset_class_code?: string | null
          asset_class_name?: string | null
          asset_id: string
          asset_type: Database["public"]["Enums"]["asset_type"]
          cost_basis?: number | null
          currency_code?: string | null
          currency_name?: string | null
          geography_code?: string | null
          geography_name?: string | null
          gross_value: number
          holder_types?: Json
          indexer?: Database["public"]["Enums"]["fi_indexer"] | null
          issuer?: string | null
          liquidity_code?: string | null
          liquidity_days?: number | null
          liquidity_name?: string | null
          maturity_date?: string | null
          name: string
          net_value: number
          quantity?: number | null
          rate?: number | null
          rate_type?: Database["public"]["Enums"]["fi_rate_type"] | null
          rf_indexer_code?: string | null
          rf_indexer_name?: string | null
          strategy_code?: string | null
          strategy_name?: string | null
          tax_exempt?: boolean | null
          ticker?: string | null
          user_id: string
          weight_pct: number
        }
        Update: {
          accounts?: Json
          asset_class_code?: string | null
          asset_class_name?: string | null
          asset_id?: string
          asset_type?: Database["public"]["Enums"]["asset_type"]
          cost_basis?: number | null
          currency_code?: string | null
          currency_name?: string | null
          geography_code?: string | null
          geography_name?: string | null
          gross_value?: number
          holder_types?: Json
          indexer?: Database["public"]["Enums"]["fi_indexer"] | null
          issuer?: string | null
          liquidity_code?: string | null
          liquidity_days?: number | null
          liquidity_name?: string | null
          maturity_date?: string | null
          name?: string
          net_value?: number
          quantity?: number | null
          rate?: number | null
          rate_type?: Database["public"]["Enums"]["fi_rate_type"] | null
          rf_indexer_code?: string | null
          rf_indexer_name?: string | null
          strategy_code?: string | null
          strategy_name?: string | null
          tax_exempt?: boolean | null
          ticker?: string | null
          user_id?: string
          weight_pct?: number
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_positions_asset_id_assets_id_fk"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portfolio_positions_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_summary: {
        Row: {
          accounts_count: number
          as_of_date: string
          cash: number
          pending_count: number
          positions_count: number
          published_at: string
          total_gross: number
          total_net: number
          user_id: string
          warnings: Json
        }
        Insert: {
          accounts_count: number
          as_of_date: string
          cash: number
          pending_count: number
          positions_count: number
          published_at?: string
          total_gross: number
          total_net: number
          user_id: string
          warnings?: Json
        }
        Update: {
          accounts_count?: number
          as_of_date?: string
          cash?: number
          pending_count?: number
          positions_count?: number
          published_at?: string
          total_gross?: number
          total_net?: number
          user_id?: string
          warnings?: Json
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_summary_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      positions: {
        Row: {
          account_id: string
          as_of_date: string
          asset_id: string
          avg_cost: number | null
          cost_basis: number | null
          currency: string
          curve_gross_value: number | null
          curve_net_value: number | null
          gross_value: number
          id: string
          import_id: string | null
          market_price: number | null
          net_value: number
          pricing_method: string | null
          quantity: number | null
          source: Database["public"]["Enums"]["position_source"]
          tax_estimate: number
          user_id: string
        }
        Insert: {
          account_id: string
          as_of_date: string
          asset_id: string
          avg_cost?: number | null
          cost_basis?: number | null
          currency?: string
          curve_gross_value?: number | null
          curve_net_value?: number | null
          gross_value: number
          id?: string
          import_id?: string | null
          market_price?: number | null
          net_value: number
          pricing_method?: string | null
          quantity?: number | null
          source: Database["public"]["Enums"]["position_source"]
          tax_estimate?: number
          user_id: string
        }
        Update: {
          account_id?: string
          as_of_date?: string
          asset_id?: string
          avg_cost?: number | null
          cost_basis?: number | null
          currency?: string
          curve_gross_value?: number | null
          curve_net_value?: number | null
          gross_value?: number
          id?: string
          import_id?: string | null
          market_price?: number | null
          net_value?: number
          pricing_method?: string | null
          quantity?: number | null
          source?: Database["public"]["Enums"]["position_source"]
          tax_estimate?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "positions_account_id_accounts_id_fk"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "positions_asset_id_assets_id_fk"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "positions_import_id_statement_imports_id_fk"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "statement_imports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "positions_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      statement_imports: {
        Row: {
          account_id: string | null
          created_at: string
          error: string | null
          file_name: string
          file_sha256: string
          id: string
          parser_key: string | null
          parser_version: string | null
          raw_extraction: Json | null
          reference_date: string | null
          statement_kind: Database["public"]["Enums"]["statement_kind"] | null
          status: Database["public"]["Enums"]["import_status"]
          storage_path: string | null
          user_id: string
          warnings: Json
        }
        Insert: {
          account_id?: string | null
          created_at?: string
          error?: string | null
          file_name: string
          file_sha256: string
          id?: string
          parser_key?: string | null
          parser_version?: string | null
          raw_extraction?: Json | null
          reference_date?: string | null
          statement_kind?: Database["public"]["Enums"]["statement_kind"] | null
          status?: Database["public"]["Enums"]["import_status"]
          storage_path?: string | null
          user_id: string
          warnings?: Json
        }
        Update: {
          account_id?: string | null
          created_at?: string
          error?: string | null
          file_name?: string
          file_sha256?: string
          id?: string
          parser_key?: string | null
          parser_version?: string | null
          raw_extraction?: Json | null
          reference_date?: string | null
          statement_kind?: Database["public"]["Enums"]["statement_kind"] | null
          status?: Database["public"]["Enums"]["import_status"]
          storage_path?: string | null
          user_id?: string
          warnings?: Json
        }
        Relationships: [
          {
            foreignKeyName: "statement_imports_account_id_accounts_id_fk"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "statement_imports_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      transactions: {
        Row: {
          account_id: string
          asset_id: string | null
          created_at: string
          currency: string
          dedupe_key: string
          fees: number
          fx_rate: number | null
          gross_amount: number
          id: string
          import_id: string | null
          net_amount: number
          quantity: number | null
          settlement_date: string | null
          taxes: number
          trade_date: string
          type: Database["public"]["Enums"]["transaction_type"]
          unit_price: number | null
          user_id: string
        }
        Insert: {
          account_id: string
          asset_id?: string | null
          created_at?: string
          currency?: string
          dedupe_key: string
          fees?: number
          fx_rate?: number | null
          gross_amount: number
          id?: string
          import_id?: string | null
          net_amount: number
          quantity?: number | null
          settlement_date?: string | null
          taxes?: number
          trade_date: string
          type: Database["public"]["Enums"]["transaction_type"]
          unit_price?: number | null
          user_id: string
        }
        Update: {
          account_id?: string
          asset_id?: string | null
          created_at?: string
          currency?: string
          dedupe_key?: string
          fees?: number
          fx_rate?: number | null
          gross_amount?: number
          id?: string
          import_id?: string | null
          net_amount?: number
          quantity?: number | null
          settlement_date?: string | null
          taxes?: number
          trade_date?: string
          type?: Database["public"]["Enums"]["transaction_type"]
          unit_price?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transactions_account_id_accounts_id_fk"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_asset_id_assets_id_fk"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_import_id_statement_imports_id_fk"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "statement_imports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transactions_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      users: {
        Row: {
          base_currency: string
          created_at: string
          id: string
          name: string
        }
        Insert: {
          base_currency?: string
          created_at?: string
          id: string
          name: string
        }
        Update: {
          base_currency?: string
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
    }
    Views: {
      v_current_positions: {
        Row: {
          account_id: string | null
          as_of_date: string | null
          asset_id: string | null
          avg_cost: number | null
          cost_basis: number | null
          currency: string | null
          curve_gross_value: number | null
          curve_net_value: number | null
          gross_value: number | null
          id: string | null
          import_id: string | null
          market_price: number | null
          net_value: number | null
          pricing_method: string | null
          quantity: number | null
          source: Database["public"]["Enums"]["position_source"] | null
          tax_estimate: number | null
          user_id: string | null
        }
        Relationships: [
          {
            foreignKeyName: "positions_account_id_accounts_id_fk"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "positions_asset_id_assets_id_fk"
            columns: ["asset_id"]
            isOneToOne: false
            referencedRelation: "assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "positions_import_id_statement_imports_id_fk"
            columns: ["import_id"]
            isOneToOne: false
            referencedRelation: "statement_imports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "positions_user_id_users_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      get_simulation_input: {
        Args: { p_holder_type: Database["public"]["Enums"]["holder_type"] }
        Returns: Json
      }
      save_goal: {
        Args: {
          p_allow_loss_sales: boolean
          p_band_pct: number
          p_holder_type: Database["public"]["Enums"]["holder_type"]
          p_locked_asset_types: string[]
          p_locked_name_patterns: string[]
          p_min_order_amount: number
          p_name: string
          p_targets: Json
        }
        Returns: string
      }
    }
    Enums: {
      allocation_dim:
        | "ASSET_CLASS"
        | "STRATEGY"
        | "RF_INDEXER"
        | "GEOGRAPHY"
        | "LIQUIDITY"
        | "CURRENCY"
      asset_type:
        | "STOCK"
        | "FII"
        | "ETF"
        | "BDR"
        | "TREASURY"
        | "FIXED_INCOME"
        | "FUND"
        | "PENSION"
        | "CRYPTO"
        | "CASH"
        | "OTHER"
      fi_indexer: "CDI" | "SELIC" | "IPCA" | "IGPM" | "PRE"
      fi_rate_type: "PCT_OF_INDEX" | "INDEX_PLUS_SPREAD" | "FIXED"
      holder_type: "PF" | "PJ"
      import_status:
        | "PENDING"
        | "PARSED"
        | "NEEDS_REVIEW"
        | "COMMITTED"
        | "FAILED"
      institution_kind: "BROKER" | "BANK" | "EXCHANGE" | "INSURER"
      position_source: "REPORTED" | "COMPUTED"
      statement_kind: "POSITION" | "TRANSACTIONS" | "MIXED"
      transaction_type:
        | "BUY"
        | "SELL"
        | "DIVIDEND"
        | "JCP"
        | "INCOME"
        | "AMORTIZATION"
        | "MATURITY"
        | "TRANSFER_IN"
        | "TRANSFER_OUT"
        | "FEE"
        | "TAX"
        | "SPLIT"
        | "BONUS"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      allocation_dim: [
        "ASSET_CLASS",
        "STRATEGY",
        "RF_INDEXER",
        "GEOGRAPHY",
        "LIQUIDITY",
        "CURRENCY",
      ],
      asset_type: [
        "STOCK",
        "FII",
        "ETF",
        "BDR",
        "TREASURY",
        "FIXED_INCOME",
        "FUND",
        "PENSION",
        "CRYPTO",
        "CASH",
        "OTHER",
      ],
      fi_indexer: ["CDI", "SELIC", "IPCA", "IGPM", "PRE"],
      fi_rate_type: ["PCT_OF_INDEX", "INDEX_PLUS_SPREAD", "FIXED"],
      holder_type: ["PF", "PJ"],
      import_status: [
        "PENDING",
        "PARSED",
        "NEEDS_REVIEW",
        "COMMITTED",
        "FAILED",
      ],
      institution_kind: ["BROKER", "BANK", "EXCHANGE", "INSURER"],
      position_source: ["REPORTED", "COMPUTED"],
      statement_kind: ["POSITION", "TRANSACTIONS", "MIXED"],
      transaction_type: [
        "BUY",
        "SELL",
        "DIVIDEND",
        "JCP",
        "INCOME",
        "AMORTIZATION",
        "MATURITY",
        "TRANSFER_IN",
        "TRANSFER_OUT",
        "FEE",
        "TAX",
        "SPLIT",
        "BONUS",
      ],
    },
  },
} as const
