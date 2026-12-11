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
      access_logs: {
        Row: {
          access_date: string
          accessed_at: string
          id: string
          user_id: string
        }
        Insert: {
          access_date?: string
          accessed_at?: string
          id?: string
          user_id: string
        }
        Update: {
          access_date?: string
          accessed_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      activity_attempts: {
        Row: {
          app_version: string | null
          attempt_id: string | null
          client_time: string | null
          cohort_id: string | null
          created_at: string
          error_message: string | null
          id: string
          kind: string
          outcome: string
          ref_id: string | null
          user_agent: string | null
          user_id: string
        }
        Insert: {
          app_version?: string | null
          attempt_id?: string | null
          client_time?: string | null
          cohort_id?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          kind: string
          outcome: string
          ref_id?: string | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          app_version?: string | null
          attempt_id?: string | null
          client_time?: string | null
          cohort_id?: string | null
          created_at?: string
          error_message?: string | null
          id?: string
          kind?: string
          outcome?: string
          ref_id?: string | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      announcements: {
        Row: {
          cohort_id: string | null
          content: string
          created_at: string
          created_by: string
          id: string
          push_sent: boolean | null
          scheduled_at: string
          title: string
        }
        Insert: {
          cohort_id?: string | null
          content: string
          created_at?: string
          created_by: string
          id?: string
          push_sent?: boolean | null
          scheduled_at?: string
          title: string
        }
        Update: {
          cohort_id?: string | null
          content?: string
          created_at?: string
          created_by?: string
          id?: string
          push_sent?: boolean | null
          scheduled_at?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "announcements_cohort_id_fkey"
            columns: ["cohort_id"]
            isOneToOne: false
            referencedRelation: "cohorts"
            referencedColumns: ["id"]
          },
        ]
      }
      attendance_attempts: {
        Row: {
          accuracy_meters: number | null
          app_version: string | null
          attempt_id: string | null
          client_time: string | null
          cohort_id: string | null
          created_at: string
          distance_meters: number | null
          error_message: string | null
          id: string
          lesson_id: string | null
          outcome: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          accuracy_meters?: number | null
          app_version?: string | null
          attempt_id?: string | null
          client_time?: string | null
          cohort_id?: string | null
          created_at?: string
          distance_meters?: number | null
          error_message?: string | null
          id?: string
          lesson_id?: string | null
          outcome: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          accuracy_meters?: number | null
          app_version?: string | null
          attempt_id?: string | null
          client_time?: string | null
          cohort_id?: string | null
          created_at?: string
          distance_meters?: number | null
          error_message?: string | null
          id?: string
          lesson_id?: string | null
          outcome?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      attendance_records: {
        Row: {
          checked_in_at: string
          id: string
          latitude: number
          lesson_id: string
          longitude: number
          marked_by: string | null
          user_id: string
        }
        Insert: {
          checked_in_at?: string
          id?: string
          latitude: number
          lesson_id: string
          longitude: number
          marked_by?: string | null
          user_id: string
        }
        Update: {
          checked_in_at?: string
          id?: string
          latitude?: number
          lesson_id?: string
          longitude?: number
          marked_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      attendance_settings: {
        Row: {
          id: string
          latitude: number
          longitude: number
          radius_meters: number
          updated_at: string
          updated_by: string
        }
        Insert: {
          id?: string
          latitude: number
          longitude: number
          radius_meters?: number
          updated_at?: string
          updated_by: string
        }
        Update: {
          id?: string
          latitude?: number
          longitude?: number
          radius_meters?: number
          updated_at?: string
          updated_by?: string
        }
        Relationships: []
      }
      book_promotions: {
        Row: {
          author: string | null
          cover_url: string | null
          created_at: string
          created_by: string
          description: string | null
          id: string
          purchase_url: string | null
          title: string
        }
        Insert: {
          author?: string | null
          cover_url?: string | null
          created_at?: string
          created_by: string
          description?: string | null
          id?: string
          purchase_url?: string | null
          title: string
        }
        Update: {
          author?: string | null
          cover_url?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          id?: string
          purchase_url?: string | null
          title?: string
        }
        Relationships: []
      }
      calendar_events: {
        Row: {
          cohort_id: string | null
          created_at: string
          created_by: string
          description: string | null
          event_date: string
          event_type: string
          id: string
          lesson_id: string | null
          location: string | null
          start_time: string | null
          title: string
        }
        Insert: {
          cohort_id?: string | null
          created_at?: string
          created_by: string
          description?: string | null
          event_date: string
          event_type?: string
          id?: string
          lesson_id?: string | null
          location?: string | null
          start_time?: string | null
          title: string
        }
        Update: {
          cohort_id?: string | null
          created_at?: string
          created_by?: string
          description?: string | null
          event_date?: string
          event_type?: string
          id?: string
          lesson_id?: string | null
          location?: string | null
          start_time?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_events_cohort_id_fkey"
            columns: ["cohort_id"]
            isOneToOne: false
            referencedRelation: "cohorts"
            referencedColumns: ["id"]
          },
        ]
      }
      certificate_templates: {
        Row: {
          background_url: string | null
          body_text: string
          created_at: string
          created_by: string
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          background_url?: string | null
          body_text?: string
          created_at?: string
          created_by: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          background_url?: string | null
          body_text?: string
          created_at?: string
          created_by?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      cohort_students: {
        Row: {
          cohort_id: string
          created_at: string
          id: string
          user_id: string
        }
        Insert: {
          cohort_id: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          cohort_id?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cohort_students_cohort_id_fkey"
            columns: ["cohort_id"]
            isOneToOne: false
            referencedRelation: "cohorts"
            referencedColumns: ["id"]
          },
        ]
      }
      cohorts: {
        Row: {
          created_at: string
          end_date: string
          gps_obrigatorio: boolean
          id: string
          is_active: boolean
          name: string
          semester: number
          start_date: string
          year: number
        }
        Insert: {
          created_at?: string
          end_date: string
          gps_obrigatorio?: boolean
          id?: string
          is_active?: boolean
          name: string
          semester: number
          start_date: string
          year: number
        }
        Update: {
          created_at?: string
          end_date?: string
          gps_obrigatorio?: boolean
          id?: string
          is_active?: boolean
          name?: string
          semester?: number
          start_date?: string
          year?: number
        }
        Relationships: []
      }
      course_evaluations: {
        Row: {
          additional_comments: string | null
          cohort_id: string
          created_at: string
          id: string
          improvements: string
          liked_most: string
          overall_rating: number
          professors_rating: number
          publicity_consent: string
          user_id: string
          would_recommend: boolean
        }
        Insert: {
          additional_comments?: string | null
          cohort_id: string
          created_at?: string
          id?: string
          improvements: string
          liked_most: string
          overall_rating: number
          professors_rating: number
          publicity_consent?: string
          user_id: string
          would_recommend: boolean
        }
        Update: {
          additional_comments?: string | null
          cohort_id?: string
          created_at?: string
          id?: string
          improvements?: string
          liked_most?: string
          overall_rating?: number
          professors_rating?: number
          publicity_consent?: string
          user_id?: string
          would_recommend?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "course_evaluations_cohort_id_fkey"
            columns: ["cohort_id"]
            isOneToOne: false
            referencedRelation: "cohorts"
            referencedColumns: ["id"]
          },
        ]
      }
      exit_feedback: {
        Row: {
          cohort_id: string | null
          created_at: string
          id: string
          improve: string | null
          liked: string | null
          user_id: string
        }
        Insert: {
          cohort_id?: string | null
          created_at?: string
          id?: string
          improve?: string | null
          liked?: string | null
          user_id: string
        }
        Update: {
          cohort_id?: string | null
          created_at?: string
          id?: string
          improve?: string | null
          liked?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exit_feedback_cohort_id_fkey"
            columns: ["cohort_id"]
            isOneToOne: false
            referencedRelation: "cohorts"
            referencedColumns: ["id"]
          },
        ]
      }
      extra_materials: {
        Row: {
          category: string
          created_at: string
          created_by: string
          description: string | null
          external_url: string | null
          file_name: string | null
          file_path: string | null
          file_size: number | null
          file_type: string | null
          id: string
          material_type: string
          order_index: number | null
          title: string
        }
        Insert: {
          category?: string
          created_at?: string
          created_by: string
          description?: string | null
          external_url?: string | null
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          file_type?: string | null
          id?: string
          material_type?: string
          order_index?: number | null
          title: string
        }
        Update: {
          category?: string
          created_at?: string
          created_by?: string
          description?: string | null
          external_url?: string | null
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          file_type?: string | null
          id?: string
          material_type?: string
          order_index?: number | null
          title?: string
        }
        Relationships: []
      }
      issued_certificates: {
        Row: {
          cohort_id: string
          email_sent: boolean | null
          id: string
          issued_at: string
          issued_by: string
          template_id: string | null
          user_id: string
        }
        Insert: {
          cohort_id: string
          email_sent?: boolean | null
          id?: string
          issued_at?: string
          issued_by: string
          template_id?: string | null
          user_id: string
        }
        Update: {
          cohort_id?: string
          email_sent?: boolean | null
          id?: string
          issued_at?: string
          issued_by?: string
          template_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "issued_certificates_cohort_id_fkey"
            columns: ["cohort_id"]
            isOneToOne: false
            referencedRelation: "cohorts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "issued_certificates_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "certificate_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      lesson_files: {
        Row: {
          created_at: string
          file_name: string
          file_path: string
          file_size: number | null
          file_type: string | null
          id: string
          is_reading: boolean
          lesson_id: string
        }
        Insert: {
          created_at?: string
          file_name: string
          file_path: string
          file_size?: number | null
          file_type?: string | null
          id?: string
          is_reading?: boolean
          lesson_id: string
        }
        Update: {
          created_at?: string
          file_name?: string
          file_path?: string
          file_size?: number | null
          file_type?: string | null
          id?: string
          is_reading?: boolean
          lesson_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lesson_files_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      lessons: {
        Row: {
          created_at: string
          description: string | null
          end_time: string | null
          event_type: string
          id: string
          mandatory_attendance: boolean
          module_id: string
          order_index: number
          professor_name: string | null
          required_reading: string | null
          scheduled_date: string | null
          start_time: string | null
          title: string
          updated_at: string
          video_url: string | null
        }
        Insert: {
          created_at?: string
          description?: string | null
          end_time?: string | null
          event_type?: string
          id?: string
          mandatory_attendance?: boolean
          module_id: string
          order_index?: number
          professor_name?: string | null
          required_reading?: string | null
          scheduled_date?: string | null
          start_time?: string | null
          title: string
          updated_at?: string
          video_url?: string | null
        }
        Update: {
          created_at?: string
          description?: string | null
          end_time?: string | null
          event_type?: string
          id?: string
          mandatory_attendance?: boolean
          module_id?: string
          order_index?: number
          professor_name?: string | null
          required_reading?: string | null
          scheduled_date?: string | null
          start_time?: string | null
          title?: string
          updated_at?: string
          video_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lessons_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "modules"
            referencedColumns: ["id"]
          },
        ]
      }
      modules: {
        Row: {
          created_at: string
          created_by: string
          description: string | null
          id: string
          order_index: number
          title: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by: string
          description?: string | null
          id?: string
          order_index?: number
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          description?: string | null
          id?: string
          order_index?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      next_cohort_interest: {
        Row: {
          created_at: string
          from_cohort_id: string | null
          notified_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          from_cohort_id?: string | null
          notified_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          from_cohort_id?: string | null
          notified_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "next_cohort_interest_from_cohort_id_fkey"
            columns: ["from_cohort_id"]
            isOneToOne: false
            referencedRelation: "cohorts"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_reads: {
        Row: {
          id: string
          read_at: string
          source_id: string
          source_type: string
          user_id: string
        }
        Insert: {
          id?: string
          read_at?: string
          source_id: string
          source_type: string
          user_id: string
        }
        Update: {
          id?: string
          read_at?: string
          source_id?: string
          source_type?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      pass: {
        Row: {
          created_at: string
          pass_temp: string
          user_id: string
        }
        Insert: {
          created_at?: string
          pass_temp: string
          user_id: string
        }
        Update: {
          created_at?: string
          pass_temp?: string
          user_id?: string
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
          is_super_admin: boolean
          phone: string | null
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email: string
          full_name?: string | null
          id: string
          is_super_admin?: boolean
          phone?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string
          full_name?: string | null
          id?: string
          is_super_admin?: boolean
          phone?: string | null
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string | null
          device_label: string | null
          endpoint: string
          id: string
          last_used_at: string | null
          p256dh: string
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string | null
          device_label?: string | null
          endpoint: string
          id?: string
          last_used_at?: string | null
          p256dh: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string | null
          device_label?: string | null
          endpoint?: string
          id?: string
          last_used_at?: string | null
          p256dh?: string
          user_id?: string
        }
        Relationships: []
      }
      quiz_drafts: {
        Row: {
          answers: NonNullable<Json>
          quiz_id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          answers?: NonNullable<Json>
          quiz_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          answers?: NonNullable<Json>
          quiz_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_drafts_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_questions: {
        Row: {
          complement: string | null
          correct_option: number | null
          expected_text: string | null
          id: string
          options: NonNullable<Json>
          order_index: number
          question: string
          question_type: string
          quiz_id: string
        }
        Insert: {
          complement?: string | null
          correct_option?: number | null
          expected_text?: string | null
          id?: string
          options?: NonNullable<Json>
          order_index?: number
          question: string
          question_type?: string
          quiz_id: string
        }
        Update: {
          complement?: string | null
          correct_option?: number | null
          expected_text?: string | null
          id?: string
          options?: NonNullable<Json>
          order_index?: number
          question?: string
          question_type?: string
          quiz_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_questions_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      quiz_responses: {
        Row: {
          answers: NonNullable<Json>
          id: string
          quiz_id: string
          score: number | null
          submitted_at: string
          user_id: string
        }
        Insert: {
          answers?: NonNullable<Json>
          id?: string
          quiz_id: string
          score?: number | null
          submitted_at?: string
          user_id: string
        }
        Update: {
          answers?: NonNullable<Json>
          id?: string
          quiz_id?: string
          score?: number | null
          submitted_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "quiz_responses_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      quizzes: {
        Row: {
          available_from: string | null
          available_until: string | null
          counts_for_completion: boolean
          created_at: string
          created_by: string
          id: string
          lesson_id: string | null
          open_notified_at: string | null
          title: string
        }
        Insert: {
          available_from?: string | null
          available_until?: string | null
          counts_for_completion?: boolean
          created_at?: string
          created_by: string
          id?: string
          lesson_id?: string | null
          open_notified_at?: string | null
          title: string
        }
        Update: {
          available_from?: string | null
          available_until?: string | null
          counts_for_completion?: boolean
          created_at?: string
          created_by?: string
          id?: string
          lesson_id?: string | null
          open_notified_at?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "quizzes_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      reading_confirmations: {
        Row: {
          confirmed_at: string
          confirmed_by_professor: boolean
          id: string
          lesson_id: string
          user_id: string
        }
        Insert: {
          confirmed_at?: string
          confirmed_by_professor?: boolean
          id?: string
          lesson_id: string
          user_id: string
        }
        Update: {
          confirmed_at?: string
          confirmed_by_professor?: boolean
          id?: string
          lesson_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reading_confirmations_lesson_id_fkey"
            columns: ["lesson_id"]
            isOneToOne: false
            referencedRelation: "lessons"
            referencedColumns: ["id"]
          },
        ]
      }
      tcc_settings: {
        Row: {
          accept_from: string | null
          cohort_id: string
          deadline: string | null
          id: string
          instructions: string | null
          template_name: string | null
          template_path: string | null
          updated_at: string
          updated_by: string
        }
        Insert: {
          accept_from?: string | null
          cohort_id: string
          deadline?: string | null
          id?: string
          instructions?: string | null
          template_name?: string | null
          template_path?: string | null
          updated_at?: string
          updated_by: string
        }
        Update: {
          accept_from?: string | null
          cohort_id?: string
          deadline?: string | null
          id?: string
          instructions?: string | null
          template_name?: string | null
          template_path?: string | null
          updated_at?: string
          updated_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "tcc_settings_cohort_id_fkey"
            columns: ["cohort_id"]
            isOneToOne: true
            referencedRelation: "cohorts"
            referencedColumns: ["id"]
          },
        ]
      }
      tcc_submission_history: {
        Row: {
          actor_id: string | null
          created_at: string
          event: string
          feedback: string | null
          file_name: string | null
          file_path: string | null
          id: string
          reviewed_at: string | null
          status_from: string | null
          status_to: string | null
          submission_id: string
          user_id: string
          version: number | null
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          event: string
          feedback?: string | null
          file_name?: string | null
          file_path?: string | null
          id?: string
          reviewed_at?: string | null
          status_from?: string | null
          status_to?: string | null
          submission_id: string
          user_id: string
          version?: number | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          event?: string
          feedback?: string | null
          file_name?: string | null
          file_path?: string | null
          id?: string
          reviewed_at?: string | null
          status_from?: string | null
          status_to?: string | null
          submission_id?: string
          user_id?: string
          version?: number | null
        }
        Relationships: []
      }
      tcc_submissions: {
        Row: {
          cohort_id: string
          created_at: string
          feedback: string | null
          file_name: string
          file_path: string
          id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          cohort_id: string
          created_at?: string
          feedback?: string | null
          file_name: string
          file_path: string
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cohort_id?: string
          created_at?: string
          feedback?: string | null
          file_name?: string
          file_path?: string
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tcc_submissions_cohort_id_fkey"
            columns: ["cohort_id"]
            isOneToOne: false
            referencedRelation: "cohorts"
            referencedColumns: ["id"]
          },
        ]
      }
      testimonials: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          content: string
          created_at: string
          id: string
          status: string
          user_id: string
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          content: string
          created_at?: string
          id?: string
          status?: string
          user_id: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          content?: string
          created_at?: string
          id?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      has_temp_password: { Args: never; Returns: boolean }
      is_staff: { Args: never; Returns: boolean }
      student_quiz: { Args: { p_quiz_id: string }; Returns: Json }
      student_quiz_summaries: {
        Args: never
        Returns: { quiz_id: string; total: number; types: Json }[]
      }
      submit_quiz: { Args: { p_answers: Json; p_quiz_id: string }; Returns: Json }
    }
    Enums: {
      app_role: "professor" | "aluno" | "admin"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      app_role: ["professor", "aluno", "admin"],
    },
  },
} as const
