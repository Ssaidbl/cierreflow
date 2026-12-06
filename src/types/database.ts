export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: { extensions?: Json; operationName?: string; query?: string; variables?: Json }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      account_deletions: {
        Row: {
          deleted_at: string
          id: number
          memberships_removed: number
          organizations_deleted: number
          reason: string
        }
        ComputedFields: never
        Insert: {
          deleted_at?: string
          id?: never
          memberships_removed: number
          organizations_deleted: number
          reason: string
        }
        Update: {
          deleted_at?: string
          id?: never
          memberships_removed?: number
          organizations_deleted?: number
          reason?: string
        }
        Relationships: []
      }
      activities: {
        Row: {
          body: string | null
          contact_id: string | null
          created_at: string
          created_by: string | null
          id: string
          lead_id: string | null
          metadata: NonNullable<Json>
          occurred_at: string
          organization_id: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          lead_id?: string | null
          metadata?: NonNullable<Json>
          occurred_at?: string
          organization_id: string
          type: string
          updated_at?: string
        }
        Update: {
          body?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          lead_id?: string | null
          metadata?: NonNullable<Json>
          occurred_at?: string
          organization_id?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'activities_contact_fk'
            columns: ['organization_id', 'contact_id']
            isOneToOne: false
            referencedRelation: 'contacts'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'activities_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'activities_lead_fk'
            columns: ['organization_id', 'lead_id']
            isOneToOne: false
            referencedRelation: 'lead_list'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'activities_lead_fk'
            columns: ['organization_id', 'lead_id']
            isOneToOne: false
            referencedRelation: 'leads'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'activities_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          actor_label: string | null
          changes: NonNullable<Json>
          created_at: string
          id: number
          organization_id: string
          record_id: string
          subject_label: string | null
          table_name: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_label?: string | null
          changes?: NonNullable<Json>
          created_at?: string
          id?: never
          organization_id: string
          record_id: string
          subject_label?: string | null
          table_name: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_label?: string | null
          changes?: NonNullable<Json>
          created_at?: string
          id?: never
          organization_id?: string
          record_id?: string
          subject_label?: string | null
          table_name?: string
        }
        Relationships: [
          {
            foreignKeyName: 'audit_logs_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'audit_logs_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
        ]
      }
      business_sectors: {
        Row: {
          code: string
          created_at: string
          description: string
          name: string
          sort_order: number
          stages: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description: string
          name: string
          sort_order: number
          stages: string[]
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string
          name?: string
          sort_order?: number
          stages?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      contact_imports: {
        Row: {
          created_at: string
          created_by: string | null
          duplicates: number
          id: string
          imported: number
          invalid: number
          organization_id: string
          request_id: string
          result: NonNullable<Json>
          total_rows: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          duplicates: number
          id?: string
          imported: number
          invalid: number
          organization_id: string
          request_id: string
          result: NonNullable<Json>
          total_rows: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          duplicates?: number
          id?: string
          imported?: number
          invalid?: number
          organization_id?: string
          request_id?: string
          result?: NonNullable<Json>
          total_rows?: number
        }
        Relationships: [
          {
            foreignKeyName: 'contact_imports_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'contact_imports_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
        ]
      }
      contacts: {
        Row: {
          company_name: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          display_name: string | null
          email: string | null
          email_normalized: string | null
          first_name: string
          id: string
          job_title: string | null
          last_name: string | null
          notes: string | null
          organization_id: string
          owner_id: string | null
          phone: string | null
          request_id: string | null
          search_text: string | null
          source: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          company_name?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          display_name?: never
          email?: string | null
          email_normalized?: never
          first_name: string
          id?: string
          job_title?: string | null
          last_name?: string | null
          notes?: string | null
          organization_id: string
          owner_id?: string | null
          phone?: string | null
          request_id?: string | null
          search_text?: never
          source?: string | null
          updated_at?: string
        }
        Update: {
          company_name?: string | null
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          display_name?: never
          email?: string | null
          email_normalized?: never
          first_name?: string
          id?: string
          job_title?: string | null
          last_name?: string | null
          notes?: string | null
          organization_id?: string
          owner_id?: string | null
          phone?: string | null
          request_id?: string | null
          search_text?: never
          source?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'contacts_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'contacts_deleted_by_fkey'
            columns: ['deleted_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'contacts_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'contacts_owner_fk'
            columns: ['organization_id', 'owner_id']
            isOneToOne: false
            referencedRelation: 'organization_members'
            referencedColumns: ['organization_id', 'user_id']
          },
        ]
      }
      leads: {
        Row: {
          closed_at: string | null
          contact_id: string
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          id: string
          lost_reason: string | null
          next_follow_up_at: string | null
          organization_id: string
          owner_id: string | null
          pipeline_id: string
          request_id: string | null
          stage_changed_at: string
          stage_id: string
          status: string
          title: string
          updated_at: string
          value: number
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          contact_id: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          lost_reason?: string | null
          next_follow_up_at?: string | null
          organization_id: string
          owner_id?: string | null
          pipeline_id: string
          request_id?: string | null
          stage_changed_at?: string
          stage_id: string
          status?: string
          title: string
          updated_at?: string
          value?: number
        }
        Update: {
          closed_at?: string | null
          contact_id?: string
          created_at?: string
          created_by?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          lost_reason?: string | null
          next_follow_up_at?: string | null
          organization_id?: string
          owner_id?: string | null
          pipeline_id?: string
          request_id?: string | null
          stage_changed_at?: string
          stage_id?: string
          status?: string
          title?: string
          updated_at?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: 'leads_contact_fk'
            columns: ['organization_id', 'contact_id']
            isOneToOne: false
            referencedRelation: 'contacts'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'leads_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'leads_deleted_by_fkey'
            columns: ['deleted_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'leads_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'leads_owner_fk'
            columns: ['organization_id', 'owner_id']
            isOneToOne: false
            referencedRelation: 'organization_members'
            referencedColumns: ['organization_id', 'user_id']
          },
          {
            foreignKeyName: 'leads_pipeline_fk'
            columns: ['organization_id', 'pipeline_id']
            isOneToOne: false
            referencedRelation: 'pipelines'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'leads_stage_fk'
            columns: ['pipeline_id', 'stage_id']
            isOneToOne: false
            referencedRelation: 'pipeline_stages'
            referencedColumns: ['pipeline_id', 'id']
          },
        ]
      }
      message_templates: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
          name: string
          organization_id: string
          sort_order: number
          source_sector: string | null
          template_key: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          organization_id: string
          sort_order?: number
          source_sector?: string | null
          template_key?: string | null
          updated_at?: string
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          organization_id?: string
          sort_order?: number
          source_sector?: string | null
          template_key?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'message_templates_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'message_templates_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'message_templates_source_sector_fkey'
            columns: ['source_sector']
            isOneToOne: false
            referencedRelation: 'business_sectors'
            referencedColumns: ['code']
          },
        ]
      }
      organization_invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          email: string
          email_normalized: string | null
          expires_at: string
          id: string
          invited_by: string | null
          organization_id: string
          revoked_at: string | null
          role: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email: string
          email_normalized?: never
          expires_at?: string
          id?: string
          invited_by?: string | null
          organization_id: string
          revoked_at?: string | null
          role: string
          token_hash: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email?: string
          email_normalized?: never
          expires_at?: string
          id?: string
          invited_by?: string | null
          organization_id?: string
          revoked_at?: string | null
          role?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: 'organization_invitations_accepted_by_fkey'
            columns: ['accepted_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'organization_invitations_invited_by_fkey'
            columns: ['invited_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'organization_invitations_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          invited_by: string | null
          organization_id: string
          role: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          invited_by?: string | null
          organization_id: string
          role: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          invited_by?: string | null
          organization_id?: string
          role?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'organization_members_invited_by_fkey'
            columns: ['invited_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'organization_members_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'organization_members_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      organization_settings: {
        Row: {
          created_at: string
          currency: string
          follow_up_default_days: number
          locale: string
          organization_id: string
          timezone: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          currency?: string
          follow_up_default_days?: number
          locale?: string
          organization_id: string
          timezone?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          currency?: string
          follow_up_default_days?: number
          locale?: string
          organization_id?: string
          timezone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'organization_settings_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: true
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
        ]
      }
      organization_subscriptions: {
        Row: {
          cancel_at: string | null
          created_at: string
          current_period_end: string | null
          current_period_start: string
          organization_id: string
          paid_until: string | null
          plan_id: string
          plan_started_on: string
          provider: string | null
          provider_reference: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cancel_at?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string
          organization_id: string
          paid_until?: string | null
          plan_id: string
          plan_started_on?: string
          provider?: string | null
          provider_reference?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          cancel_at?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string
          organization_id?: string
          paid_until?: string | null
          plan_id?: string
          plan_started_on?: string
          provider?: string | null
          provider_reference?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'organization_subscriptions_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: true
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'organization_subscriptions_plan_id_fkey'
            columns: ['plan_id']
            isOneToOne: false
            referencedRelation: 'plans'
            referencedColumns: ['id']
          },
        ]
      }
      organizations: {
        Row: {
          address_line: string | null
          business_email: string | null
          business_phone: string | null
          city: string | null
          created_at: string
          created_by: string | null
          id: string
          industry: string | null
          legal_name: string | null
          name: string
          postal_code: string | null
          request_id: string | null
          sector: string
          state: string | null
          tax_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address_line?: string | null
          business_email?: string | null
          business_phone?: string | null
          city?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          industry?: string | null
          legal_name?: string | null
          name: string
          postal_code?: string | null
          request_id?: string | null
          sector?: string
          state?: string | null
          tax_id?: string | null
          updated_at?: string
        }
        Update: {
          address_line?: string | null
          business_email?: string | null
          business_phone?: string | null
          city?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          industry?: string | null
          legal_name?: string | null
          name?: string
          postal_code?: string | null
          request_id?: string | null
          sector?: string
          state?: string | null
          tax_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'organizations_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'organizations_sector_fkey'
            columns: ['sector']
            isOneToOne: false
            referencedRelation: 'business_sectors'
            referencedColumns: ['code']
          },
        ]
      }
      payment_requests: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          expires_at: string
          failure_code: string | null
          id: string
          kind: string
          lead_id: string
          method: string
          organization_id: string
          paid_at: string | null
          provider: string
          provider_reference: string | null
          qr_image: string | null
          quote_link_id: string | null
          sent_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          expires_at?: string
          failure_code?: string | null
          id?: string
          kind?: string
          lead_id: string
          method: string
          organization_id: string
          paid_at?: string | null
          provider?: string
          provider_reference?: string | null
          qr_image?: string | null
          quote_link_id?: string | null
          sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          expires_at?: string
          failure_code?: string | null
          id?: string
          kind?: string
          lead_id?: string
          method?: string
          organization_id?: string
          paid_at?: string | null
          provider?: string
          provider_reference?: string | null
          qr_image?: string | null
          quote_link_id?: string | null
          sent_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'payment_requests_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'payment_requests_lead_fk'
            columns: ['organization_id', 'lead_id']
            isOneToOne: false
            referencedRelation: 'lead_list'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'payment_requests_lead_fk'
            columns: ['organization_id', 'lead_id']
            isOneToOne: false
            referencedRelation: 'leads'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'payment_requests_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'payment_requests_quote_link_fk'
            columns: ['organization_id', 'quote_link_id']
            isOneToOne: false
            referencedRelation: 'quote_links'
            referencedColumns: ['organization_id', 'id']
          },
        ]
      }
      payment_webhook_events: {
        Row: {
          detail: string | null
          event_id: string
          event_type: string
          id: number
          organization_id: string
          payment_request_id: string
          provider: string
          received_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          detail?: string | null
          event_id: string
          event_type: string
          id?: never
          organization_id: string
          payment_request_id: string
          provider?: string
          received_at?: string
          status?: string
        }
        Update: {
          detail?: string | null
          event_id?: string
          event_type?: string
          id?: never
          organization_id?: string
          payment_request_id?: string
          provider?: string
          received_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: 'payment_webhook_events_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'payment_webhook_events_request_fk'
            columns: ['organization_id', 'payment_request_id']
            isOneToOne: false
            referencedRelation: 'payment_requests'
            referencedColumns: ['organization_id', 'id']
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          created_at: string
          id: string
          lead_id: string
          organization_id: string
          paid_at: string
          payment_request_id: string
          provider: string
          provider_transaction_id: string
          tracking_key: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          lead_id: string
          organization_id: string
          paid_at: string
          payment_request_id: string
          provider?: string
          provider_transaction_id: string
          tracking_key?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          lead_id?: string
          organization_id?: string
          paid_at?: string
          payment_request_id?: string
          provider?: string
          provider_transaction_id?: string
          tracking_key?: string | null
        }
        Relationships: [
          {
            foreignKeyName: 'payments_lead_fk'
            columns: ['organization_id', 'lead_id']
            isOneToOne: false
            referencedRelation: 'lead_list'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'payments_lead_fk'
            columns: ['organization_id', 'lead_id']
            isOneToOne: false
            referencedRelation: 'leads'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'payments_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'payments_request_fk'
            columns: ['organization_id', 'payment_request_id']
            isOneToOne: false
            referencedRelation: 'payment_requests'
            referencedColumns: ['organization_id', 'id']
          },
        ]
      }
      pipeline_stages: {
        Row: {
          color: string | null
          created_at: string
          id: string
          name: string
          organization_id: string
          pipeline_id: string
          position: number
          stage_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          created_at?: string
          id?: string
          name: string
          organization_id: string
          pipeline_id: string
          position: number
          stage_type?: string
          updated_at?: string
        }
        Update: {
          color?: string | null
          created_at?: string
          id?: string
          name?: string
          organization_id?: string
          pipeline_id?: string
          position?: number
          stage_type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'pipeline_stages_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pipeline_stages_organization_id_pipeline_id_fkey'
            columns: ['organization_id', 'pipeline_id']
            isOneToOne: false
            referencedRelation: 'pipelines'
            referencedColumns: ['organization_id', 'id']
          },
        ]
      }
      pipelines: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          is_default: boolean
          name: string
          organization_id: string
          position: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_default?: boolean
          name: string
          organization_id: string
          position?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          is_default?: boolean
          name?: string
          organization_id?: string
          position?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'pipelines_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'pipelines_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
        ]
      }
      plans: {
        Row: {
          code: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          max_active_leads: number | null
          max_contacts: number | null
          max_members: number | null
          max_pipelines: number | null
          name: string
          price_lock_months: number | null
          price_monthly: number
          price_monthly_after_lock: number | null
          setup_fee: number
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          max_active_leads?: number | null
          max_contacts?: number | null
          max_members?: number | null
          max_pipelines?: number | null
          name: string
          price_lock_months?: number | null
          price_monthly?: number
          price_monthly_after_lock?: number | null
          setup_fee?: number
          sort_order?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          max_active_leads?: number | null
          max_contacts?: number | null
          max_members?: number | null
          max_pipelines?: number | null
          name?: string
          price_lock_months?: number | null
          price_monthly?: number
          price_monthly_after_lock?: number | null
          setup_fee?: number
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string
          full_name: string | null
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email: string
          full_name?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string
          full_name?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      quote_links: {
        Row: {
          created_at: string
          created_by: string | null
          deposit_amount: number
          expires_at: string
          id: string
          lead_id: string
          organization_id: string
          revoked_at: string | null
          revoked_by: string | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          deposit_amount: number
          expires_at?: string
          id?: string
          lead_id: string
          organization_id: string
          revoked_at?: string | null
          revoked_by?: string | null
          token_hash: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          deposit_amount?: number
          expires_at?: string
          id?: string
          lead_id?: string
          organization_id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: 'quote_links_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'quote_links_lead_fk'
            columns: ['organization_id', 'lead_id']
            isOneToOne: false
            referencedRelation: 'lead_list'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'quote_links_lead_fk'
            columns: ['organization_id', 'lead_id']
            isOneToOne: false
            referencedRelation: 'leads'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'quote_links_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'quote_links_revoked_by_fkey'
            columns: ['revoked_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      sector_message_templates: {
        Row: {
          body: string
          name: string
          sector_code: string
          sort_order: number
          template_key: string
        }
        ComputedFields: never
        Insert: {
          body: string
          name: string
          sector_code: string
          sort_order: number
          template_key: string
        }
        Update: {
          body?: string
          name?: string
          sector_code?: string
          sort_order?: number
          template_key?: string
        }
        Relationships: [
          {
            foreignKeyName: 'sector_message_templates_sector_code_fkey'
            columns: ['sector_code']
            isOneToOne: false
            referencedRelation: 'business_sectors'
            referencedColumns: ['code']
          },
        ]
      }
      task_assignments: {
        Row: {
          assigned_by: string | null
          created_at: string
          organization_id: string
          task_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_by?: string | null
          created_at?: string
          organization_id: string
          task_id: string
          user_id: string
        }
        Update: {
          assigned_by?: string | null
          created_at?: string
          organization_id?: string
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'task_assignments_assigned_by_fkey'
            columns: ['assigned_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'task_assignments_member_fk'
            columns: ['organization_id', 'user_id']
            isOneToOne: false
            referencedRelation: 'organization_members'
            referencedColumns: ['organization_id', 'user_id']
          },
          {
            foreignKeyName: 'task_assignments_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'task_assignments_task_fk'
            columns: ['organization_id', 'task_id']
            isOneToOne: false
            referencedRelation: 'task_list'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'task_assignments_task_fk'
            columns: ['organization_id', 'task_id']
            isOneToOne: false
            referencedRelation: 'tasks'
            referencedColumns: ['organization_id', 'id']
          },
        ]
      }
      tasks: {
        Row: {
          completed_at: string | null
          completed_by: string | null
          contact_id: string | null
          created_at: string
          created_by: string | null
          description: string | null
          due_at: string | null
          id: string
          lead_id: string | null
          organization_id: string
          priority: string
          request_id: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          completed_by?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_at?: string | null
          id?: string
          lead_id?: string | null
          organization_id: string
          priority?: string
          request_id?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          completed_at?: string | null
          completed_by?: string | null
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_at?: string | null
          id?: string
          lead_id?: string | null
          organization_id?: string
          priority?: string
          request_id?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'tasks_completed_by_fkey'
            columns: ['completed_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'tasks_contact_fk'
            columns: ['organization_id', 'contact_id']
            isOneToOne: false
            referencedRelation: 'contacts'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'tasks_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'tasks_lead_fk'
            columns: ['organization_id', 'lead_id']
            isOneToOne: false
            referencedRelation: 'lead_list'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'tasks_lead_fk'
            columns: ['organization_id', 'lead_id']
            isOneToOne: false
            referencedRelation: 'leads'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'tasks_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
        ]
      }
      terms_acceptances: {
        Row: {
          accepted_at: string
          id: number
          terms_version: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          id?: never
          terms_version: string
          user_id?: string
        }
        Update: {
          accepted_at?: string
          id?: never
          terms_version?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: 'terms_acceptances_terms_version_fkey'
            columns: ['terms_version']
            isOneToOne: false
            referencedRelation: 'terms_versions'
            referencedColumns: ['version']
          },
          {
            foreignKeyName: 'terms_acceptances_user_id_fkey'
            columns: ['user_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
        ]
      }
      terms_versions: {
        Row: {
          published_at: string
          summary: string
          version: string
        }
        ComputedFields: never
        Insert: {
          published_at?: string
          summary: string
          version: string
        }
        Update: {
          published_at?: string
          summary?: string
          version?: string
        }
        Relationships: []
      }
      usage_events: {
        Row: {
          actor_id: string | null
          event_type: string
          id: number
          metadata: NonNullable<Json>
          occurred_at: string
          organization_id: string
          quantity: number
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          event_type: string
          id?: never
          metadata?: NonNullable<Json>
          occurred_at?: string
          organization_id: string
          quantity?: number
        }
        Update: {
          actor_id?: string | null
          event_type?: string
          id?: never
          metadata?: NonNullable<Json>
          occurred_at?: string
          organization_id?: string
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: 'usage_events_actor_id_fkey'
            columns: ['actor_id']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'usage_events_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
        ]
      }
    }
    Views: {
      contact_timeline: {
        Row: {
          body: string | null
          contact_id: string | null
          created_at: string | null
          created_by: string | null
          id: string | null
          lead_deleted_at: string | null
          lead_id: string | null
          lead_title: string | null
          metadata: Json | null
          occurred_at: string | null
          organization_id: string | null
          timeline_contact_id: string | null
          type: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      lead_list: {
        Row: {
          closed_at: string | null
          contact_company: string | null
          contact_first_name: string | null
          contact_id: string
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          id: string
          lost_reason: string | null
          next_follow_up_at: string | null
          organization_id: string
          owner_id: string | null
          pipeline_id: string
          search_text: string | null
          stage_changed_at: string
          stage_id: string
          status: string
          title: string
          updated_at: string
          value: number
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: 'leads_contact_fk'
            columns: ['organization_id', 'contact_id']
            isOneToOne: false
            referencedRelation: 'contacts'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'leads_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'leads_deleted_by_fkey'
            columns: ['deleted_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'leads_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'leads_owner_fk'
            columns: ['organization_id', 'owner_id']
            isOneToOne: false
            referencedRelation: 'organization_members'
            referencedColumns: ['organization_id', 'user_id']
          },
          {
            foreignKeyName: 'leads_pipeline_fk'
            columns: ['organization_id', 'pipeline_id']
            isOneToOne: false
            referencedRelation: 'pipelines'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'leads_stage_fk'
            columns: ['pipeline_id', 'stage_id']
            isOneToOne: false
            referencedRelation: 'pipeline_stages'
            referencedColumns: ['pipeline_id', 'id']
          },
        ]
      }
      task_list: {
        Row: {
          assignee_ids: string[] | null
          completed_at: string | null
          completed_by: string | null
          contact_first_name: string | null
          contact_id: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          created_by: string | null
          description: string | null
          due_at: string | null
          id: string
          lead_id: string | null
          lead_status: string | null
          lead_title: string | null
          organization_id: string
          priority: string
          related_contact_id: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: 'tasks_completed_by_fkey'
            columns: ['completed_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'tasks_contact_fk'
            columns: ['organization_id', 'contact_id']
            isOneToOne: false
            referencedRelation: 'contacts'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'tasks_created_by_fkey'
            columns: ['created_by']
            isOneToOne: false
            referencedRelation: 'profiles'
            referencedColumns: ['id']
          },
          {
            foreignKeyName: 'tasks_lead_fk'
            columns: ['organization_id', 'lead_id']
            isOneToOne: false
            referencedRelation: 'lead_list'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'tasks_lead_fk'
            columns: ['organization_id', 'lead_id']
            isOneToOne: false
            referencedRelation: 'leads'
            referencedColumns: ['organization_id', 'id']
          },
          {
            foreignKeyName: 'tasks_organization_id_fkey'
            columns: ['organization_id']
            isOneToOne: false
            referencedRelation: 'organizations'
            referencedColumns: ['id']
          },
        ]
      }
    }
    Functions: {
      accept_invitation: { Args: { p_token: string }; Returns: string }
      accept_terms: { Args: { p_version: string }; Returns: string }
      add_pipeline_stage: { Args: { p_name: string; p_pipeline_id: string }; Returns: string }
      apply_pey_payment: {
        Args: {
          p_amount: number
          p_event_id: string
          p_event_type: string
          p_organization_id: string
          p_paid_at: string
          p_payment_request_id: string
          p_tracking_key: string
          p_transaction_id: string
        }
        Returns: string
      }
      apply_sector_template: { Args: { p_organization_id: string }; Returns: Json }
      change_member_role: {
        Args: { p_organization_id: string; p_role: string; p_user_id: string }
        Returns: undefined
      }
      create_invitation: {
        Args: { p_email: string; p_organization_id: string; p_role?: string }
        Returns: string
      }
      create_organization: {
        Args: { p_name: string; p_request_id?: string; p_sector?: string }
        Returns: string
      }
      create_quote_link: { Args: { p_deposit_amount: number; p_lead_id: string }; Returns: string }
      create_task: {
        Args: {
          p_assignee_ids?: string[]
          p_contact_id?: string
          p_description?: string
          p_due_at?: string
          p_lead_id?: string
          p_organization_id: string
          p_priority?: string
          p_request_id?: string
          p_title: string
        }
        Returns: string
      }
      dashboard_pipeline_value: {
        Args: { p_organization_id: string }
        Returns: {
          lead_count: number
          stage_id: string
          stage_name: string
          stage_position: number
          total_value: number
        }[]
      }
      dashboard_recent_activity: {
        Args: { p_limit?: number; p_organization_id: string }
        Returns: {
          author_name: string
          body: string
          contact_id: string
          contact_name: string
          id: string
          lead_id: string
          lead_title: string
          metadata: Json
          occurred_at: string
          type: string
        }[]
      }
      dashboard_summary: {
        Args: { p_now?: string; p_organization_id: string; p_period?: string }
        Returns: {
          active_leads: number
          close_rate: number
          collected_amount: number
          collected_count: number
          has_won: boolean
          lost_count: number
          overdue_tasks: number
          pending_leads: number
          period_end: string
          period_start: string
          sales_amount: number
          sales_count: number
          total_contacts: number
          total_leads: number
        }[]
      }
      export_activities: {
        Args: { p_after?: string; p_limit?: number; p_organization_id: string }
        Returns: {
          author_name: string
          body: string
          contact_name: string
          created_at: string
          id: string
          lead_title: string
          occurred_at: string
          type: string
        }[]
      }
      export_contacts: {
        Args: { p_after?: string; p_limit?: number; p_organization_id: string }
        Returns: {
          company_name: string
          created_at: string
          email: string
          first_name: string
          id: string
          job_title: string
          last_name: string
          notes: string
          owner_name: string
          phone: string
          source: string
          updated_at: string
        }[]
      }
      export_leads: {
        Args: { p_after?: string; p_limit?: number; p_organization_id: string }
        Returns: {
          closed_at: string
          contact_name: string
          contact_phone: string
          created_at: string
          id: string
          lost_reason: string
          next_follow_up_at: string
          owner_name: string
          stage_name: string
          status: string
          title: string
          updated_at: string
          value: number
        }[]
      }
      export_tasks: {
        Args: { p_after?: string; p_limit?: number; p_organization_id: string }
        Returns: {
          assignees: string
          completed_at: string
          contact_name: string
          created_at: string
          created_by_name: string
          description: string
          due_at: string
          id: string
          lead_title: string
          priority: string
          status: string
          title: string
        }[]
      }
      find_contact_duplicates: {
        Args: {
          p_display_name?: string
          p_email?: string
          p_exclude_id?: string
          p_organization_id: string
          p_phone?: string
        }
        Returns: {
          display_name: string
          email: string
          id: string
          phone: string
          reason: string
        }[]
      }
      get_invitation: {
        Args: { p_token: string }
        Returns: {
          expires_at: string
          organization_name: string
          role: string
        }[]
      }
      get_terms_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          accepted_at: string
          current_version: string
          previously_accepted: boolean
          summary: string
        }[]
      }
      import_contacts: {
        Args: {
          p_dry_run?: boolean
          p_organization_id: string
          p_request_id?: string
          p_rows: Json
        }
        Returns: Json
      }
      quick_add_lead: {
        Args: {
          p_existing_contact_id?: string
          p_first_name: string
          p_last_name?: string
          p_organization_id: string
          p_phone: string
          p_request_id?: string
          p_title: string
          p_value?: number
        }
        Returns: {
          contact_created: boolean
          contact_id: string
          lead_id: string
        }[]
      }
      reorder_pipeline_stages: {
        Args: { p_pipeline_id: string; p_stage_ids: string[] }
        Returns: undefined
      }
      search_contacts: {
        Args: { p_organization_id: string; p_search?: string }
        Returns: {
          company_name: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          display_name: string | null
          email: string | null
          email_normalized: string | null
          first_name: string
          id: string
          job_title: string | null
          last_name: string | null
          notes: string | null
          organization_id: string
          owner_id: string | null
          phone: string | null
          request_id: string | null
          search_text: string | null
          source: string | null
          updated_at: string
        }[]
        SetofOptions: {
          from: '*'
          to: 'contacts'
          isOneToOne: false
          isSetofReturn: true
        }
      }
      search_leads: {
        Args: { p_organization_id: string; p_search?: string }
        Returns: {
          closed_at: string | null
          contact_company: string | null
          contact_first_name: string | null
          contact_id: string
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          created_by: string | null
          deleted_at: string | null
          deleted_by: string | null
          id: string
          lost_reason: string | null
          next_follow_up_at: string | null
          organization_id: string
          owner_id: string | null
          pipeline_id: string
          search_text: string | null
          stage_changed_at: string
          stage_id: string
          status: string
          title: string
          updated_at: string
          value: number
        }[]
        SetofOptions: {
          from: '*'
          to: 'lead_list'
          isOneToOne: false
          isSetofReturn: true
        }
      }
      start_data_export: {
        Args: { p_entities: string[]; p_format: string; p_organization_id: string }
        Returns: Json
      }
      transfer_ownership: {
        Args: { p_new_owner_id: string; p_organization_id: string }
        Returns: undefined
      }
      unpaid_charges: {
        Args: { p_organization_id: string }
        Returns: {
          amount: number
          contact_id: string
          contact_name: string
          contact_phone: string
          expired_at: string
          lead_id: string
          lead_title: string
          status: string
        }[]
      }
      update_task: {
        Args: {
          p_assignee_ids: string[]
          p_description: string
          p_due_at: string
          p_priority: string
          p_task_id: string
          p_title: string
        }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, 'public'>]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Views'])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema['Tables'] & DefaultSchema['Views'])
    ? (DefaultSchema['Tables'] & DefaultSchema['Views'])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema['Tables'] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables']
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions['schema']]['Tables'][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema['Tables']
    ? DefaultSchema['Tables'][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema['Enums'] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums']
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions['schema']]['Enums'][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema['Enums']
    ? DefaultSchema['Enums'][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema['CompositeTypes'] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes']
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions['schema']]['CompositeTypes'][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema['CompositeTypes']
    ? DefaultSchema['CompositeTypes'][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
