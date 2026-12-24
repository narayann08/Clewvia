// Generated from the live schema by Supabase type generation. Don't edit by
// hand: regenerate after every migration so queries are checked against the
// tables as they actually are.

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
      analyses: {
        Row: {
          adapter: string | null
          commit_sha: string | null
          coverage: Json | null
          created_at: string
          error: string | null
          finished_at: string | null
          format_version: number | null
          id: string
          labelling: Json | null
          message: string | null
          not_extracted: Json | null
          org_id: string
          project_id: string
          run_id: string
          stage: Database["public"]["Enums"]["analysis_stage"]
          started_at: string
          status: Database["public"]["Enums"]["analysis_status"]
        }
        ComputedFields: never
        Insert: {
          adapter?: string | null
          commit_sha?: string | null
          coverage?: Json | null
          created_at?: string
          error?: string | null
          finished_at?: string | null
          format_version?: number | null
          id?: string
          labelling?: Json | null
          message?: string | null
          not_extracted?: Json | null
          org_id: string
          project_id: string
          run_id?: string
          stage?: Database["public"]["Enums"]["analysis_stage"]
          started_at?: string
          status?: Database["public"]["Enums"]["analysis_status"]
        }
        Update: {
          adapter?: string | null
          commit_sha?: string | null
          coverage?: Json | null
          created_at?: string
          error?: string | null
          finished_at?: string | null
          format_version?: number | null
          id?: string
          labelling?: Json | null
          message?: string | null
          not_extracted?: Json | null
          org_id?: string
          project_id?: string
          run_id?: string
          stage?: Database["public"]["Enums"]["analysis_stage"]
          started_at?: string
          status?: Database["public"]["Enums"]["analysis_status"]
        }
        Relationships: [
          {
            foreignKeyName: "analyses_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "analyses_org_id_project_id_fkey"
            columns: ["org_id", "project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["org_id", "id"]
          },
        ]
      }
      conversations: {
        Row: {
          analysis_id: string
          org_id: string
          run_id: string
          turns: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          analysis_id: string
          org_id: string
          run_id: string
          turns: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          analysis_id?: string
          org_id?: string
          run_id?: string
          turns?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_org_id_analysis_id_fkey"
            columns: ["org_id", "analysis_id"]
            isOneToOne: false
            referencedRelation: "analyses"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "conversations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      edges: {
        Row: {
          analysis_id: string
          id: number
          kind: Database["public"]["Enums"]["edge_kind"]
          org_id: string
          source_path: string
          target_path: string
        }
        ComputedFields: never
        Insert: {
          analysis_id: string
          id?: never
          kind: Database["public"]["Enums"]["edge_kind"]
          org_id: string
          source_path: string
          target_path: string
        }
        Update: {
          analysis_id?: string
          id?: never
          kind?: Database["public"]["Enums"]["edge_kind"]
          org_id?: string
          source_path?: string
          target_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "edges_org_id_analysis_id_source_path_fkey"
            columns: ["org_id", "analysis_id", "source_path"]
            isOneToOne: false
            referencedRelation: "files"
            referencedColumns: ["org_id", "analysis_id", "path"]
          },
          {
            foreignKeyName: "edges_org_id_analysis_id_target_path_fkey"
            columns: ["org_id", "analysis_id", "target_path"]
            isOneToOne: false
            referencedRelation: "files"
            referencedColumns: ["org_id", "analysis_id", "path"]
          },
          {
            foreignKeyName: "edges_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      explanations: {
        Row: {
          body: string
          content_hash: string
          created_at: string
          id: number
          model: string
          org_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          content_hash: string
          created_at?: string
          id?: never
          model: string
          org_id: string
        }
        Update: {
          body?: string
          content_hash?: string
          created_at?: string
          id?: never
          model?: string
          org_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "explanations_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      file_roles: {
        Row: {
          analysis_id: string
          file_path: string
          org_id: string
          role: string
          source: Database["public"]["Enums"]["role_source"]
        }
        ComputedFields: never
        Insert: {
          analysis_id: string
          file_path: string
          org_id: string
          role: string
          source: Database["public"]["Enums"]["role_source"]
        }
        Update: {
          analysis_id?: string
          file_path?: string
          org_id?: string
          role?: string
          source?: Database["public"]["Enums"]["role_source"]
        }
        Relationships: [
          {
            foreignKeyName: "file_roles_org_id_analysis_id_file_path_fkey"
            columns: ["org_id", "analysis_id", "file_path"]
            isOneToOne: true
            referencedRelation: "files"
            referencedColumns: ["org_id", "analysis_id", "path"]
          },
          {
            foreignKeyName: "file_roles_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      files: {
        Row: {
          analysis_id: string
          content_hash: string
          entry: boolean
          folder: string
          line_count: number
          org_id: string
          path: string
        }
        ComputedFields: never
        Insert: {
          analysis_id: string
          content_hash: string
          entry: boolean
          folder: string
          line_count: number
          org_id: string
          path: string
        }
        Update: {
          analysis_id?: string
          content_hash?: string
          entry?: boolean
          folder?: string
          line_count?: number
          org_id?: string
          path?: string
        }
        Relationships: [
          {
            foreignKeyName: "files_org_id_analysis_id_fkey"
            columns: ["org_id", "analysis_id"]
            isOneToOne: false
            referencedRelation: "analyses"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "files_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      insights: {
        Row: {
          analysis_id: string
          id: number
          kind: Database["public"]["Enums"]["insight_kind"]
          org_id: string
          paths: string[]
        }
        ComputedFields: never
        Insert: {
          analysis_id: string
          id?: never
          kind: Database["public"]["Enums"]["insight_kind"]
          org_id: string
          paths: string[]
        }
        Update: {
          analysis_id?: string
          id?: never
          kind?: Database["public"]["Enums"]["insight_kind"]
          org_id?: string
          paths?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "insights_org_id_analysis_id_fkey"
            columns: ["org_id", "analysis_id"]
            isOneToOne: false
            referencedRelation: "analyses"
            referencedColumns: ["org_id", "id"]
          },
          {
            foreignKeyName: "insights_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
        }
        Update: {
          created_at?: string
          id?: string
        }
        Relationships: []
      }
      projects: {
        Row: {
          created_at: string
          id: string
          name: string
          org_id: string
          owner: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          org_id: string
          owner: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          org_id?: string
          owner?: string
        }
        Relationships: [
          {
            foreignKeyName: "projects_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      role_labels: {
        Row: {
          content_hash: string
          created_at: string
          model: string
          org_id: string
          role: string | null
        }
        ComputedFields: never
        Insert: {
          content_hash: string
          created_at?: string
          model: string
          org_id: string
          role?: string | null
        }
        Update: {
          content_hash?: string
          created_at?: string
          model?: string
          org_id?: string
          role?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "role_labels_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      routes: {
        Row: {
          analysis_id: string
          file_path: string
          id: number
          line: number | null
          method: string
          org_id: string
          pattern: string
        }
        ComputedFields: never
        Insert: {
          analysis_id: string
          file_path: string
          id?: never
          line?: number | null
          method: string
          org_id: string
          pattern: string
        }
        Update: {
          analysis_id?: string
          file_path?: string
          id?: never
          line?: number | null
          method?: string
          org_id?: string
          pattern?: string
        }
        Relationships: [
          {
            foreignKeyName: "routes_org_id_analysis_id_file_path_fkey"
            columns: ["org_id", "analysis_id", "file_path"]
            isOneToOne: false
            referencedRelation: "files"
            referencedColumns: ["org_id", "analysis_id", "path"]
          },
          {
            foreignKeyName: "routes_org_id_fkey"
            columns: ["org_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      analysis_graph: { Args: { p_analysis_id: string }; Returns: Json }
      store_analysis: {
        Args: {
          p_adapter: string
          p_analysis_id: string
          p_coverage: Json
          p_edges: Json
          p_files: Json
          p_format_version: number
          p_labelling: Json
          p_labels: Json
          p_message: string
          p_not_extracted: Json
          p_routes: Json
          p_run_id: string
        }
        Returns: boolean
      }
      take_allowance: { Args: { p_kind: string }; Returns: undefined }
    }
    Enums: {
      analysis_stage: "fetch" | "select" | "parse" | "store"
      analysis_status: "running" | "complete" | "failed"
      edge_kind: "import" | "re_export" | "dynamic_import" | "require"
      insight_kind: "unimported" | "cycle" | "heavily_imported" | "oversized"
      role_source: "convention" | "model"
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
      analysis_stage: ["fetch", "select", "parse", "store"],
      analysis_status: ["running", "complete", "failed"],
      edge_kind: ["import", "re_export", "dynamic_import", "require"],
      insight_kind: ["unimported", "cycle", "heavily_imported", "oversized"],
      role_source: ["convention", "model"],
    },
  },
} as const
