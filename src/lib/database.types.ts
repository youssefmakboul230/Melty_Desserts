// Generated from the live Supabase schema. Regenerate after every migration.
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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          actor_role: string | null
          created_at: string
          entity_id: string | null
          entity_type: string
          id: number
          new_data: Json | null
          old_data: Json | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_role?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          id?: never
          new_data?: Json | null
          old_data?: Json | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_role?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          id?: never
          new_data?: Json | null
          old_data?: Json | null
        }
        Relationships: []
      }
      bundle_items: {
        Row: {
          bundle_product_id: string
          id: string
          quantity: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          bundle_product_id: string
          id?: string
          quantity: number
          variant_id: string
        }
        Update: {
          bundle_product_id?: string
          id?: string
          quantity?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bundle_items_bundle_product_id_fkey"
            columns: ["bundle_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bundle_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      business_settings: {
        Row: {
          description: string | null
          is_public: boolean
          is_sensitive: boolean
          key: string
          updated_at: string
          updated_by: string | null
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          is_public?: boolean
          is_sensitive?: boolean
          key: string
          updated_at?: string
          updated_by?: string | null
          value: NonNullable<Json>
        }
        Update: {
          description?: string | null
          is_public?: boolean
          is_sensitive?: boolean
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "business_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      cancellation_reasons: {
        Row: {
          code: string
          display_order: number
          is_active: boolean
          label_ar: string
          label_en: string
        }
        ComputedFields: never
        Insert: {
          code: string
          display_order?: number
          is_active?: boolean
          label_ar: string
          label_en: string
        }
        Update: {
          code?: string
          display_order?: number
          is_active?: boolean
          label_ar?: string
          label_en?: string
        }
        Relationships: []
      }
      cart_items: {
        Row: {
          cart_id: string
          quantity: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          cart_id: string
          quantity: number
          variant_id: string
        }
        Update: {
          cart_id?: string
          quantity?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cart_items_cart_id_fkey"
            columns: ["cart_id"]
            isOneToOne: false
            referencedRelation: "carts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cart_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      carts: {
        Row: {
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      categories: {
        Row: {
          created_at: string
          display_order: number
          id: string
          image_path: string | null
          is_active: boolean
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          id?: string
          image_path?: string | null
          is_active?: boolean
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_order?: number
          id?: string
          image_path?: string | null
          is_active?: boolean
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      category_translations: {
        Row: {
          category_id: string
          description: string | null
          locale: string
          name: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          description?: string | null
          locale: string
          name: string
        }
        Update: {
          category_id?: string
          description?: string | null
          locale?: string
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "category_translations_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      cleanup_runs: {
        Row: {
          bytes_freed: number
          details: Json | null
          dry_run: boolean
          error: string | null
          files_deleted: number
          finished_at: string | null
          id: string
          kind: string
          rows_affected: number
          started_at: string
          status: string
          trigger_source: string
          triggered_by: string | null
        }
        ComputedFields: never
        Insert: {
          bytes_freed?: number
          details?: Json | null
          dry_run?: boolean
          error?: string | null
          files_deleted?: number
          finished_at?: string | null
          id?: string
          kind: string
          rows_affected?: number
          started_at?: string
          status?: string
          trigger_source: string
          triggered_by?: string | null
        }
        Update: {
          bytes_freed?: number
          details?: Json | null
          dry_run?: boolean
          error?: string | null
          files_deleted?: number
          finished_at?: string | null
          id?: string
          kind?: string
          rows_affected?: number
          started_at?: string
          status?: string
          trigger_source?: string
          triggered_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cleanup_runs_triggered_by_fkey"
            columns: ["triggered_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_addresses: {
        Row: {
          address_line: string
          created_at: string
          customer_id: string
          delivery_zone_id: string | null
          details: string | null
          id: string
          is_default: boolean
        }
        ComputedFields: never
        Insert: {
          address_line: string
          created_at?: string
          customer_id: string
          delivery_zone_id?: string | null
          details?: string | null
          id?: string
          is_default?: boolean
        }
        Update: {
          address_line?: string
          created_at?: string
          customer_id?: string
          delivery_zone_id?: string | null
          details?: string | null
          id?: string
          is_default?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "customer_addresses_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_addresses_delivery_zone_id_fkey"
            columns: ["delivery_zone_id"]
            isOneToOne: false
            referencedRelation: "delivery_zones"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_notes: {
        Row: {
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          note: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          note: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          note?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_notes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_notes_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          created_at: string
          email: string | null
          full_name: string
          id: string
          phone: string
          updated_at: string
          user_id: string | null
          whatsapp_number: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          full_name: string
          id?: string
          phone: string
          updated_at?: string
          user_id?: string | null
          whatsapp_number?: string | null
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          phone?: string
          updated_at?: string
          user_id?: string | null
          whatsapp_number?: string | null
        }
        Relationships: []
      }
      delivery_zones: {
        Row: {
          created_at: string
          display_order: number
          distance_km: number | null
          est_minutes_max: number | null
          est_minutes_min: number | null
          fee: number
          free_delivery_threshold: number | null
          governorate: string | null
          id: string
          is_active: boolean
          name_ar: string
          name_en: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          distance_km?: number | null
          est_minutes_max?: number | null
          est_minutes_min?: number | null
          fee: number
          free_delivery_threshold?: number | null
          governorate?: string | null
          id?: string
          is_active?: boolean
          name_ar: string
          name_en: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_order?: number
          distance_km?: number | null
          est_minutes_max?: number | null
          est_minutes_min?: number | null
          fee?: number
          free_delivery_threshold?: number | null
          governorate?: string | null
          id?: string
          is_active?: boolean
          name_ar?: string
          name_en?: string
          updated_at?: string
        }
        Relationships: []
      }
      discount_codes: {
        Row: {
          code: string
          created_at: string
          ends_at: string | null
          id: string
          is_active: boolean
          kind: string
          max_discount: number | null
          max_uses: number | null
          min_subtotal: number
          starts_at: string | null
          updated_at: string
          uses: number
          value: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          ends_at?: string | null
          id?: string
          is_active?: boolean
          kind: string
          max_discount?: number | null
          max_uses?: number | null
          min_subtotal?: number
          starts_at?: string | null
          updated_at?: string
          uses?: number
          value: number
        }
        Update: {
          code?: string
          created_at?: string
          ends_at?: string | null
          id?: string
          is_active?: boolean
          kind?: string
          max_discount?: number | null
          max_uses?: number | null
          min_subtotal?: number
          starts_at?: string | null
          updated_at?: string
          uses?: number
          value?: number
        }
        Relationships: []
      }
      expenses: {
        Row: {
          amount: number
          category: string
          created_at: string
          created_by: string | null
          id: string
          note: string | null
          spent_on: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          category: string
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          spent_on?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          spent_on?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "expenses_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory: {
        Row: {
          low_stock_threshold: number
          quantity: number
          updated_at: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          low_stock_threshold?: number
          quantity?: number
          updated_at?: string
          variant_id: string
        }
        Update: {
          low_stock_threshold?: number
          quantity?: number
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: true
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_movements: {
        Row: {
          created_at: string
          created_by: string | null
          delta: number
          id: string
          movement_type: string
          new_quantity: number
          order_id: string | null
          previous_quantity: number
          reason: string | null
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          delta: number
          id?: string
          movement_type: string
          new_quantity: number
          order_id?: string | null
          previous_quantity: number
          reason?: string | null
          variant_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          delta?: number
          id?: string
          movement_type?: string
          new_quantity?: number
          order_id?: string | null
          previous_quantity?: number
          reason?: string | null
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_movements_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_accounts: {
        Row: {
          balance: number
          customer_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          customer_id: string
          updated_at?: string
        }
        Update: {
          balance?: number
          customer_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_accounts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: true
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      loyalty_transactions: {
        Row: {
          balance_after: number
          created_at: string
          created_by: string | null
          customer_id: string
          id: string
          note: string | null
          order_id: string | null
          points: number
          type: string
        }
        ComputedFields: never
        Insert: {
          balance_after: number
          created_at?: string
          created_by?: string | null
          customer_id: string
          id?: string
          note?: string | null
          order_id?: string | null
          points: number
          type: string
        }
        Update: {
          balance_after?: number
          created_at?: string
          created_by?: string | null
          customer_id?: string
          id?: string
          note?: string | null
          order_id?: string | null
          points?: number
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "loyalty_transactions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_transactions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "loyalty_transactions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      message_templates: {
        Row: {
          body: string
          id: string
          is_active: boolean
          key: string
          locale: string
          updated_at: string
          updated_by: string | null
          wa_template_name: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          id?: string
          is_active?: boolean
          key: string
          locale: string
          updated_at?: string
          updated_by?: string | null
          wa_template_name?: string | null
        }
        Update: {
          body?: string
          id?: string
          is_active?: boolean
          key?: string
          locale?: string
          updated_at?: string
          updated_by?: string | null
          wa_template_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "message_templates_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          attempts: number
          channel: string
          created_at: string
          customer_id: string | null
          dedupe_key: string | null
          id: string
          last_error: string | null
          locale: string
          order_id: string | null
          payload: NonNullable<Json>
          sent_at: string | null
          status: string
          template_key: string
          user_id: string | null
          whatsapp_message_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          channel: string
          created_at?: string
          customer_id?: string | null
          dedupe_key?: string | null
          id?: string
          last_error?: string | null
          locale?: string
          order_id?: string | null
          payload?: NonNullable<Json>
          sent_at?: string | null
          status?: string
          template_key: string
          user_id?: string | null
          whatsapp_message_id?: string | null
        }
        Update: {
          attempts?: number
          channel?: string
          created_at?: string
          customer_id?: string | null
          dedupe_key?: string | null
          id?: string
          last_error?: string | null
          locale?: string
          order_id?: string | null
          payload?: NonNullable<Json>
          sent_at?: string | null
          status?: string
          template_key?: string
          user_id?: string | null
          whatsapp_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notifications_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notifications_whatsapp_message_id_fkey"
            columns: ["whatsapp_message_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      offers: {
        Row: {
          category_id: string | null
          created_at: string
          created_by: string | null
          ends_at: string | null
          id: string
          is_active: boolean
          name_ar: string
          name_en: string
          percent: number
          product_id: string | null
          scope: string
          starts_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          ends_at?: string | null
          id?: string
          is_active?: boolean
          name_ar: string
          name_en: string
          percent: number
          product_id?: string | null
          scope: string
          starts_at?: string | null
          updated_at?: string
        }
        Update: {
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          ends_at?: string | null
          id?: string
          is_active?: boolean
          name_ar?: string
          name_en?: string
          percent?: number
          product_id?: string | null
          scope?: string
          starts_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "offers_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offers_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "offers_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      order_access_tokens: {
        Row: {
          created_at: string
          order_id: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          order_id: string
          token_hash: string
        }
        Update: {
          created_at?: string
          order_id?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_access_tokens_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_adjustments: {
        Row: {
          created_at: string
          created_by: string | null
          created_txid: number
          id: string
          new_delivery_fee: number
          new_discount: number
          new_total: number
          old_delivery_fee: number
          old_discount: number
          old_total: number
          order_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          created_txid?: number
          id?: string
          new_delivery_fee: number
          new_discount: number
          new_total: number
          old_delivery_fee: number
          old_discount: number
          old_total: number
          order_id: string
          reason: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_txid?: number
          id?: string
          new_delivery_fee?: number
          new_discount?: number
          new_total?: number
          old_delivery_fee?: number
          old_discount?: number
          old_total?: number
          order_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_adjustments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_adjustments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_item_changes: {
        Row: {
          created_at: string
          created_by: string | null
          created_txid: number
          id: string
          new_quantity: number
          old_quantity: number
          order_id: string
          order_item_id: string
          product_name_ar: string | null
          product_name_en: string
          unit_price: number
          variant_label: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          created_txid?: number
          id?: string
          new_quantity: number
          old_quantity: number
          order_id: string
          order_item_id: string
          product_name_ar?: string | null
          product_name_en: string
          unit_price: number
          variant_label?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          created_txid?: number
          id?: string
          new_quantity?: number
          old_quantity?: number
          order_id?: string
          order_item_id?: string
          product_name_ar?: string | null
          product_name_en?: string
          unit_price?: number
          variant_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_item_changes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_item_changes_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_item_costs: {
        Row: {
          order_item_id: string
          unit_cost: number
        }
        ComputedFields: never
        Insert: {
          order_item_id: string
          unit_cost: number
        }
        Update: {
          order_item_id?: string
          unit_cost?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_item_costs_order_item_id_fkey"
            columns: ["order_item_id"]
            isOneToOne: true
            referencedRelation: "order_items"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          id: string
          line_total: number
          order_id: string
          product_id: string
          product_name_ar: string | null
          product_name_en: string
          quantity: number
          sku: string
          unit_price: number
          variant_id: string
          variant_label: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          line_total: number
          order_id: string
          product_id: string
          product_name_ar?: string | null
          product_name_en: string
          quantity: number
          sku: string
          unit_price: number
          variant_id: string
          variant_label?: string | null
        }
        Update: {
          id?: string
          line_total?: number
          order_id?: string
          product_id?: string
          product_name_ar?: string | null
          product_name_en?: string
          quantity?: number
          sku?: string
          unit_price?: number
          variant_id?: string
          variant_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      order_notes: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          note: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          note: string
          order_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_notes_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_notes_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_status_history: {
        Row: {
          changed_by: string | null
          created_at: string
          from_status: Database["public"]["Enums"]["order_status"] | null
          id: string
          order_id: string
          reason: string | null
          to_status: Database["public"]["Enums"]["order_status"]
        }
        ComputedFields: never
        Insert: {
          changed_by?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["order_status"] | null
          id?: string
          order_id: string
          reason?: string | null
          to_status: Database["public"]["Enums"]["order_status"]
        }
        Update: {
          changed_by?: string | null
          created_at?: string
          from_status?: Database["public"]["Enums"]["order_status"] | null
          id?: string
          order_id?: string
          reason?: string | null
          to_status?: Database["public"]["Enums"]["order_status"]
        }
        Relationships: [
          {
            foreignKeyName: "order_status_history_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_status_history_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          address_details: string | null
          address_line: string
          cancellation_reason: string | null
          cancellation_reason_code: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          created_at: string
          customer_id: string
          customer_locale: string
          customer_name: string
          customer_notes: string | null
          delivery_distance_km: number | null
          delivery_fee: number
          delivery_lat: number | null
          delivery_lng: number | null
          delivery_zone_id: string | null
          delivery_zone_name: string
          discount: number
          discount_code: string | null
          id: string
          idempotency_key: string | null
          loyalty_discount: number
          loyalty_points_redeemed: number
          order_number: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          payment_status: Database["public"]["Enums"]["payment_status"]
          phone: string
          source: Database["public"]["Enums"]["order_source"]
          status: Database["public"]["Enums"]["order_status"]
          subtotal: number
          total: number
          updated_at: string
          whatsapp_number: string | null
        }
        ComputedFields: never
        Insert: {
          address_details?: string | null
          address_line: string
          cancellation_reason?: string | null
          cancellation_reason_code?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          customer_id: string
          customer_locale?: string
          customer_name: string
          customer_notes?: string | null
          delivery_distance_km?: number | null
          delivery_fee: number
          delivery_lat?: number | null
          delivery_lng?: number | null
          delivery_zone_id?: string | null
          delivery_zone_name: string
          discount?: number
          discount_code?: string | null
          id?: string
          idempotency_key?: string | null
          loyalty_discount?: number
          loyalty_points_redeemed?: number
          order_number?: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          payment_status?: Database["public"]["Enums"]["payment_status"]
          phone: string
          source?: Database["public"]["Enums"]["order_source"]
          status: Database["public"]["Enums"]["order_status"]
          subtotal: number
          total: number
          updated_at?: string
          whatsapp_number?: string | null
        }
        Update: {
          address_details?: string | null
          address_line?: string
          cancellation_reason?: string | null
          cancellation_reason_code?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          created_at?: string
          customer_id?: string
          customer_locale?: string
          customer_name?: string
          customer_notes?: string | null
          delivery_distance_km?: number | null
          delivery_fee?: number
          delivery_lat?: number | null
          delivery_lng?: number | null
          delivery_zone_id?: string | null
          delivery_zone_name?: string
          discount?: number
          discount_code?: string | null
          id?: string
          idempotency_key?: string | null
          loyalty_discount?: number
          loyalty_points_redeemed?: number
          order_number?: string
          payment_method?: Database["public"]["Enums"]["payment_method"]
          payment_status?: Database["public"]["Enums"]["payment_status"]
          phone?: string
          source?: Database["public"]["Enums"]["order_source"]
          status?: Database["public"]["Enums"]["order_status"]
          subtotal?: number
          total?: number
          updated_at?: string
          whatsapp_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_cancellation_reason_code_fkey"
            columns: ["cancellation_reason_code"]
            isOneToOne: false
            referencedRelation: "cancellation_reasons"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "orders_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_delivery_zone_id_fkey"
            columns: ["delivery_zone_id"]
            isOneToOne: false
            referencedRelation: "delivery_zones"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_proofs: {
        Row: {
          claimed_order_ref: string | null
          file_deleted_at: string | null
          id: string
          mime_type: string | null
          order_id: string | null
          rejection_reason: string | null
          review_notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          sha256: string | null
          size_bytes: number | null
          source: string
          status: Database["public"]["Enums"]["proof_status"]
          storage_bucket: string
          storage_path: string | null
          submitted_at: string
          whatsapp_from: string | null
          whatsapp_message_id: string | null
        }
        ComputedFields: never
        Insert: {
          claimed_order_ref?: string | null
          file_deleted_at?: string | null
          id?: string
          mime_type?: string | null
          order_id?: string | null
          rejection_reason?: string | null
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sha256?: string | null
          size_bytes?: number | null
          source: string
          status?: Database["public"]["Enums"]["proof_status"]
          storage_bucket?: string
          storage_path?: string | null
          submitted_at?: string
          whatsapp_from?: string | null
          whatsapp_message_id?: string | null
        }
        Update: {
          claimed_order_ref?: string | null
          file_deleted_at?: string | null
          id?: string
          mime_type?: string | null
          order_id?: string | null
          rejection_reason?: string | null
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sha256?: string | null
          size_bytes?: number | null
          source?: string
          status?: Database["public"]["Enums"]["proof_status"]
          storage_bucket?: string
          storage_path?: string | null
          submitted_at?: string
          whatsapp_from?: string | null
          whatsapp_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_proofs_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_proofs_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_verification_logs: {
        Row: {
          action: string
          created_at: string
          created_txid: number
          id: string
          notes: string | null
          order_id: string
          performed_by: string
          proof_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          created_txid?: number
          id?: string
          notes?: string | null
          order_id: string
          performed_by: string
          proof_id?: string | null
        }
        Update: {
          action?: string
          created_at?: string
          created_txid?: number
          id?: string
          notes?: string | null
          order_id?: string
          performed_by?: string
          proof_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_verification_logs_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_verification_logs_performed_by_fkey"
            columns: ["performed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_verification_logs_proof_id_fkey"
            columns: ["proof_id"]
            isOneToOne: false
            referencedRelation: "payment_proofs"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          id: string
          kind: string
          note: string | null
          order_id: string
          recorded_by: string | null
          reference: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          kind: string
          note?: string | null
          order_id: string
          recorded_by?: string | null
          reference?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          kind?: string
          note?: string | null
          order_id?: string
          recorded_by?: string | null
          reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      permissions: {
        Row: {
          description: string
          key: string
        }
        ComputedFields: never
        Insert: {
          description: string
          key: string
        }
        Update: {
          description?: string
          key?: string
        }
        Relationships: []
      }
      product_categories: {
        Row: {
          category_id: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          product_id: string
        }
        Update: {
          category_id?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_categories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_categories_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_images: {
        Row: {
          alt_ar: string | null
          alt_en: string | null
          created_at: string
          display_order: number
          id: string
          is_primary: boolean
          product_id: string
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          alt_ar?: string | null
          alt_en?: string | null
          created_at?: string
          display_order?: number
          id?: string
          is_primary?: boolean
          product_id: string
          storage_path: string
        }
        Update: {
          alt_ar?: string | null
          alt_en?: string | null
          created_at?: string
          display_order?: number
          id?: string
          is_primary?: boolean
          product_id?: string
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_images_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_translations: {
        Row: {
          allergens: string | null
          description: string | null
          ingredients: string | null
          locale: string
          name: string
          product_id: string
          storage_instructions: string | null
        }
        ComputedFields: never
        Insert: {
          allergens?: string | null
          description?: string | null
          ingredients?: string | null
          locale: string
          name: string
          product_id: string
          storage_instructions?: string | null
        }
        Update: {
          allergens?: string | null
          description?: string | null
          ingredients?: string | null
          locale?: string
          name?: string
          product_id?: string
          storage_instructions?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_translations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_variants: {
        Row: {
          created_at: string
          display_order: number
          id: string
          is_active: boolean
          label_ar: string | null
          label_en: string | null
          price: number
          product_id: string
          sale_price: number | null
          sku: string
          updated_at: string
          weight_grams: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          label_ar?: string | null
          label_en?: string | null
          price: number
          product_id: string
          sale_price?: number | null
          sku: string
          updated_at?: string
          weight_grams?: number | null
        }
        Update: {
          created_at?: string
          display_order?: number
          id?: string
          is_active?: boolean
          label_ar?: string | null
          label_en?: string | null
          price?: number
          product_id?: string
          sale_price?: number | null
          sku?: string
          updated_at?: string
          weight_grams?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          created_at: string
          display_order: number
          id: string
          is_best_seller: boolean
          is_featured: boolean
          chocolate_id: string | null
          filling_id: string | null
          is_component: boolean
          is_new: boolean
          mix_shape_ids: string[]
          pieces: number | null
          nut_id: string | null
          shape_id: string | null
          slug: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          id?: string
          is_best_seller?: boolean
          is_featured?: boolean
          chocolate_id?: string | null
          filling_id?: string | null
          is_component?: boolean
          is_new?: boolean
          mix_shape_ids?: string[]
          pieces?: number | null
          nut_id?: string | null
          shape_id?: string | null
          slug: string
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          display_order?: number
          id?: string
          is_best_seller?: boolean
          is_featured?: boolean
          chocolate_id?: string | null
          filling_id?: string | null
          is_component?: boolean
          is_new?: boolean
          mix_shape_ids?: string[]
          pieces?: number | null
          nut_id?: string | null
          shape_id?: string | null
          slug?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      product_options: {
        Row: {
          created_at: string
          display_order: number
          id: string
          kind: string
          name_ar: string
          name_en: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_order?: number
          id?: string
          kind: string
          name_ar: string
          name_en: string
        }
        Update: {
          created_at?: string
          display_order?: number
          id?: string
          kind?: string
          name_ar?: string
          name_en?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          is_active: boolean
          locale: string
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name?: string | null
          id: string
          is_active?: boolean
          locale?: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          is_active?: boolean
          locale?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      role_permissions: {
        Row: {
          permission_key: string
          role_id: number
        }
        ComputedFields: never
        Insert: {
          permission_key: string
          role_id: number
        }
        Update: {
          permission_key?: string
          role_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "role_permissions_permission_key_fkey"
            columns: ["permission_key"]
            isOneToOne: false
            referencedRelation: "permissions"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "role_permissions_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
        ]
      }
      roles: {
        Row: {
          created_at: string
          id: number
          key: string
          name_ar: string
          name_en: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: never
          key: string
          name_ar: string
          name_en: string
        }
        Update: {
          created_at?: string
          id?: never
          key?: string
          name_ar?: string
          name_en?: string
        }
        Relationships: []
      }
      storage_deletion_logs: {
        Row: {
          bucket: string
          category: string | null
          deleted_at: string
          deleted_by: string | null
          id: string
          method: string
          order_id: string | null
          path: string
          reason: string | null
          run_id: string | null
          size_bytes: number | null
        }
        ComputedFields: never
        Insert: {
          bucket: string
          category?: string | null
          deleted_at?: string
          deleted_by?: string | null
          id?: string
          method: string
          order_id?: string | null
          path: string
          reason?: string | null
          run_id?: string | null
          size_bytes?: number | null
        }
        Update: {
          bucket?: string
          category?: string | null
          deleted_at?: string
          deleted_by?: string | null
          id?: string
          method?: string
          order_id?: string | null
          path?: string
          reason?: string | null
          run_id?: string | null
          size_bytes?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "storage_deletion_logs_deleted_by_fkey"
            columns: ["deleted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storage_deletion_logs_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "cleanup_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_file_records: {
        Row: {
          bucket: string
          category: string
          created_at: string
          deleted_at: string | null
          exclude_from_cleanup: boolean
          id: string
          mime_type: string | null
          order_id: string | null
          path: string
          sha256: string | null
          size_bytes: number
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          bucket: string
          category: string
          created_at?: string
          deleted_at?: string | null
          exclude_from_cleanup?: boolean
          id?: string
          mime_type?: string | null
          order_id?: string | null
          path: string
          sha256?: string | null
          size_bytes: number
          uploaded_by?: string | null
        }
        Update: {
          bucket?: string
          category?: string
          created_at?: string
          deleted_at?: string | null
          exclude_from_cleanup?: boolean
          id?: string
          mime_type?: string | null
          order_id?: string | null
          path?: string
          sha256?: string | null
          size_bytes?: number
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "storage_file_records_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "storage_file_records_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_retention_rules: {
        Row: {
          category: string
          enabled: boolean
          retention_days: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          enabled?: boolean
          retention_days: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          category?: string
          enabled?: boolean
          retention_days?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "storage_retention_rules_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          granted_at: string
          granted_by: string | null
          role_id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_by?: string | null
          role_id: number
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string | null
          role_id?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_granted_by_fkey"
            columns: ["granted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_role_id_fkey"
            columns: ["role_id"]
            isOneToOne: false
            referencedRelation: "roles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_roles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      variant_costs: {
        Row: {
          cost: number
          updated_at: string
          updated_by: string | null
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          cost: number
          updated_at?: string
          updated_by?: string | null
          variant_id: string
        }
        Update: {
          cost?: number
          updated_at?: string
          updated_by?: string | null
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "variant_costs_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "variant_costs_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: true
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      website_content: {
        Row: {
          content: NonNullable<Json>
          display_order: number
          id: string
          is_active: boolean
          key: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          content?: NonNullable<Json>
          display_order?: number
          id?: string
          is_active?: boolean
          key: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          content?: NonNullable<Json>
          display_order?: number
          id?: string
          is_active?: boolean
          key?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "website_content_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_conversations: {
        Row: {
          assigned_to: string | null
          bot_paused: boolean
          created_at: string
          customer_id: string | null
          display_name: string | null
          id: string
          last_inbound_at: string | null
          last_message_at: string | null
          wa_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          bot_paused?: boolean
          created_at?: string
          customer_id?: string | null
          display_name?: string | null
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string | null
          wa_id: string
        }
        Update: {
          assigned_to?: string | null
          bot_paused?: boolean
          created_at?: string
          customer_id?: string | null
          display_name?: string | null
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string | null
          wa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_conversations_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_conversations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_messages: {
        Row: {
          body: string | null
          conversation_id: string
          created_at: string
          direction: string
          error: string | null
          id: string
          media_id: string | null
          media_mime: string | null
          msg_type: string
          order_id: string | null
          status: string
          status_updated_at: string | null
          storage_bucket: string | null
          storage_path: string | null
          wa_message_id: string | null
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          conversation_id: string
          created_at?: string
          direction: string
          error?: string | null
          id?: string
          media_id?: string | null
          media_mime?: string | null
          msg_type: string
          order_id?: string | null
          status?: string
          status_updated_at?: string | null
          storage_bucket?: string | null
          storage_path?: string | null
          wa_message_id?: string | null
        }
        Update: {
          body?: string | null
          conversation_id?: string
          created_at?: string
          direction?: string
          error?: string | null
          id?: string
          media_id?: string | null
          media_mime?: string | null
          msg_type?: string
          order_id?: string | null
          status?: string
          status_updated_at?: string | null
          storage_bucket?: string | null
          storage_path?: string | null
          wa_message_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "whatsapp_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_messages_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_webhook_events: {
        Row: {
          error: string | null
          event_key: string
          id: string
          payload: NonNullable<Json>
          processed_at: string | null
          received_at: string
        }
        ComputedFields: never
        Insert: {
          error?: string | null
          event_key: string
          id?: string
          payload: NonNullable<Json>
          processed_at?: string | null
          received_at?: string
        }
        Update: {
          error?: string | null
          event_key?: string
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          received_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      adjust_order: {
        Args: {
          p_delivery_fee: number
          p_extra_discount: number
          p_order: string
          p_reason: string
        }
        Returns: Json
      }
      adjust_stock: {
        Args: {
          p_delta: number
          p_order?: string
          p_reason?: string
          p_type: string
          p_variant: string
        }
        Returns: {
          created_at: string
          created_by: string | null
          delta: number
          id: string
          movement_type: string
          new_quantity: number
          order_id: string | null
          previous_quantity: number
          reason: string | null
          variant_id: string
        }
        SetofOptions: {
          from: "*"
          to: "inventory_movements"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      compute_quote: {
        Args: {
          p_code?: string
          p_items: Json
          p_lat?: number
          p_lng?: number
          p_zone: string
        }
        Returns: Json
      }
      edit_order_items: {
        Args: {
          p_add: Json
          p_items: Json
          p_order: string
          p_seen?: string
        }
        Returns: Json
      }
      has_permission: { Args: { p: string }; Returns: boolean }
      import_shopify_order: { Args: { p: Json }; Returns: Json }
      is_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_super_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_trusted_context: { Args: Record<PropertyKey, never>; Returns: boolean }
      my_permissions: { Args: Record<PropertyKey, never>; Returns: string[] }
      offer_percent: { Args: { p_product: string }; Returns: number }
      place_order: { Args: { p: Json }; Returns: Json }
      record_payment_proof: {
        Args: {
          p_mime: string
          p_order: string
          p_path: string
          p_sha256: string
          p_size: number
          p_source: string
          p_whatsapp_from?: string
        }
        Returns: string
      }
      report_products: {
        Args: { p_from: string; p_to: string }
        Returns: {
          cost: number
          lines_without_cost: number
          name_ar: string
          name_en: string
          orders: number
          product_id: string
          profit: number
          qty: number
          revenue: number
        }[]
      }
      report_sales_daily: {
        Args: { p_from: string; p_to: string }
        Returns: {
          day: string
          delivery: number
          items_net: number
          orders: number
          total: number
        }[]
      }
      report_summary: {
        Args: { p_from: string; p_to: string }
        Returns: {
          cogs: number
          delivery: number
          expenses: number
          items_net: number
          lines_without_cost: number
          orders: number
          total_sales: number
        }[]
      }
      set_stock: {
        Args: { p_quantity: number; p_variant: string }
        Returns: undefined
      }
      set_low_stock_threshold: {
        Args: { p_threshold: number; p_variant: string }
        Returns: undefined
      }
      variant_stock_status: {
        Args: { p_variant_ids: string[] }
        Returns: {
          in_stock: boolean
          low_stock: boolean
          max_qty: number
          variant_id: string
        }[]
      }
      verify_payment: {
        Args: { p_action: string; p_notes?: string; p_order: string }
        Returns: Json
      }
    }
    Enums: {
      order_source: "WEBSITE" | "WHATSAPP" | "ADMIN" | "SHOPIFY"
      order_status:
        | "AWAITING_PAYMENT"
        | "AWAITING_PAYMENT_VERIFICATION"
        | "CONFIRMED"
        | "PREPARING"
        | "READY_FOR_DELIVERY"
        | "OUT_FOR_DELIVERY"
        | "DELIVERED"
        | "CANCELLED"
      payment_method: "COD" | "INSTAPAY"
      payment_status:
        | "UNPAID"
        | "AWAITING_VERIFICATION"
        | "PAID"
        | "REJECTED"
        | "REFUND_REVIEW"
        | "REFUNDED"
      proof_status: "SUBMITTED" | "ACCEPTED" | "REJECTED" | "SUPERSEDED"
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
      order_source: ["WEBSITE", "WHATSAPP", "ADMIN", "SHOPIFY"],
      order_status: [
        "AWAITING_PAYMENT",
        "AWAITING_PAYMENT_VERIFICATION",
        "CONFIRMED",
        "PREPARING",
        "READY_FOR_DELIVERY",
        "OUT_FOR_DELIVERY",
        "DELIVERED",
        "CANCELLED",
      ],
      payment_method: ["COD", "INSTAPAY"],
      payment_status: [
        "UNPAID",
        "AWAITING_VERIFICATION",
        "PAID",
        "REJECTED",
        "REFUND_REVIEW",
        "REFUNDED",
      ],
      proof_status: ["SUBMITTED", "ACCEPTED", "REJECTED", "SUPERSEDED"],
    },
  },
} as const
