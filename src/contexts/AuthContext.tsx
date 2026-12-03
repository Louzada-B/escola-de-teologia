import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';

type Profile = Database['public']['Tables']['profiles']['Row'];

interface AuthContextType {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  loading: boolean;
  hasActiveCohort: boolean | null; // null = still checking, true/false for students
  hasCompletedCohort: boolean; // true se tem turma inativa (curso encerrado)
  hasEligibleCompletion: boolean; // true se completou com critérios mínimos
  /** Aluno ainda com a senha provisória de 6 números: precisa criar a própria antes de usar o portal. null = verificando. */
  mustChangePassword: boolean | null;
  /** Chamado depois que o aluno cria a própria senha. */
  markPasswordChanged: () => void;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  profile: null,
  loading: true,
  hasActiveCohort: null,
  hasCompletedCohort: false,
  hasEligibleCompletion: false,
  mustChangePassword: null,
  markPasswordChanged: () => {},
  signOut: async () => {},
  refreshProfile: async () => {},
});

export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasActiveCohort, setHasActiveCohort] = useState<boolean | null>(null);
  const [hasCompletedCohort, setHasCompletedCohort] = useState<boolean>(false);
  const [hasEligibleCompletion, setHasEligibleCompletion] = useState<boolean>(false);
  const [mustChangePassword, setMustChangePassword] = useState<boolean | null>(null);
  // Depois que o aluno cria a senha, uma consulta atrasada (disparada pelo
  // próprio updateUser) não pode reativar a troca obrigatória.
  const passwordChangedRef = useRef(false);

  const loadProfile = async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      console.error('Erro ao carregar perfil:', error.message);
      return null;
    }
    return data;
  };

  const checkCohortAccess = async (userId: string, role: string) => {
    // Admin and professor always have access
    if (role === 'admin' || role === 'professor') {
      setHasActiveCohort(true);
      return;
    }

    const { data, error } = await supabase
      .from('cohort_students')
      .select('cohort_id, cohorts!inner(is_active)')
      .eq('user_id', userId)
      .eq('cohorts.is_active', true);

    if (error) {
      console.error('Erro ao verificar turma:', error.message);
      setHasActiveCohort(true);
      return;
    }

    const active = data && data.length > 0;
    setHasActiveCohort(active);

    // Se não tem turma ativa, verifica se tem turma inativa (curso encerrado)
    if (!active) {
      const { data: inactiveData } = await supabase
        .from('cohort_students')
        .select('cohort_id, cohorts!inner(is_active)')
        .eq('user_id', userId)
        .eq('cohorts.is_active', false);
      const hasInactive = !!(inactiveData && inactiveData.length > 0);
      setHasCompletedCohort(hasInactive);

      if (hasInactive) {
        // Verifica critérios mínimos de formação
        const cohortId = (inactiveData![0] as any).cohort_id;
        const { data: cohortInfo } = await supabase
          .from('cohorts').select('start_date, end_date').eq('id', cohortId).single();

        if (cohortInfo) {
          const todayStr = new Date().toISOString().slice(0, 10);
          const { data: lessons } = await supabase
            .from('lessons')
            .select('id, event_type, scheduled_date')
            .gte('scheduled_date', cohortInfo.start_date)
            .lte('scheduled_date', cohortInfo.end_date)
            .eq('mandatory_attendance', true);

          // Só aulas já realizadas como denominador (igual ao dashboard)
          const regular = (lessons || [])
            .filter((l: any) => l.event_type === 'aula' && l.scheduled_date <= todayStr);
          const { data: att } = await supabase
            .from('attendance_records').select('lesson_id').eq('user_id', userId);
          const attIds = new Set((att || []).map((a: any) => a.lesson_id));
          const attDone = regular.filter((l: any) => attIds.has(l.id)).length;
          const attReg = regular.length > 0 ? (attDone / regular.length) * 100 : 100;

          // Só quizzes já VENCIDOS (available_until já passou) entram na
          // conta, igual Leitura -- ainda dentro do prazo não pesa contra.
          const nowIso = new Date().toISOString();
          // Só questionários DA TURMA: antes contava os de todas as turmas, e com
          // uma turma nova em andamento quem já concluiu perdia o acesso à
          // Conclusão. A turma do questionário vem da data da aula (ou da
          // abertura, se não tiver aula), igual ao Painel.
          const { data: quizzes } = await supabase
            .from('quizzes').select('id, counts_for_completion, available_from, lessons(scheduled_date)')
            .lt('available_until', nowIso).not('available_until', 'is', null);
          const inCohort = (q: { available_from: string | null; lessons: { scheduled_date: string | null } | null }) => {
            const d = q.lessons?.scheduled_date ?? (q.available_from ? String(q.available_from).slice(0, 10) : null);
            return !!d && d >= cohortInfo.start_date && d <= cohortInfo.end_date;
          };
          const countingQuizzes = (quizzes || []).filter((q) => q.counts_for_completion !== false && inCohort(q));
          const totalQuiz = countingQuizzes.length;
          const { data: responses } = await supabase
            .from('quiz_responses').select('quiz_id').eq('user_id', userId);
          const countingQuizIds = new Set(countingQuizzes.map((q: any) => q.id));
          const answeredIds = new Set((responses || []).map((r: any) => r.quiz_id).filter((id: string) => countingQuizIds.has(id)));
          const quizPct = totalQuiz > 0 ? (answeredIds.size / totalQuiz) * 100 : 100;

          // Leituras obrigatórias já vencidas (mesmo raciocínio: só o que já passou do prazo)
          const { data: readingLessons } = await supabase
            .from('lessons')
            .select('id, scheduled_date, start_time, required_reading')
            .gte('scheduled_date', cohortInfo.start_date)
            .lte('scheduled_date', cohortInfo.end_date)
            .not('required_reading', 'is', null);
          const nowDate = new Date();
          const pastReadingLessons = (readingLessons || []).filter((l: any) => {
            if (!l.scheduled_date) return false;
            const dt = new Date(`${l.scheduled_date}T${l.start_time || '23:59'}`);
            return dt <= nowDate;
          });
          const totalReadings = pastReadingLessons.length;
          const readingLessonIds = pastReadingLessons.map((l: any) => l.id);
          const { data: readingConfs } = readingLessonIds.length
            ? await supabase.from('reading_confirmations').select('lesson_id').eq('user_id', userId).in('lesson_id', readingLessonIds)
            : { data: [] as any[] };
          const readingPct = totalReadings > 0 ? ((readingConfs || []).length / totalReadings) * 100 : 100;

          // Verifica TCC aprovado
          const { data: tccData } = await supabase
            .from('tcc_submissions')
            .select('status')
            .eq('user_id', userId)
            .eq('cohort_id', cohortId)
            .eq('status', 'approved')
            .maybeSingle();
          const tccApproved = !!tccData;

          setHasEligibleCompletion(attReg >= 75 && quizPct >= 75 && readingPct >= 75 && tccApproved);
        }
      } else {
        setHasEligibleCompletion(false);
      }
    } else {
      setHasCompletedCohort(false);
    }
  };

  useEffect(() => {
    let isMounted = true;

    const syncAuthState = async (nextSession: Session | null) => {
      if (!isMounted) return;
      setSession(nextSession);

      if (!nextSession?.user) {
        setProfile(null);
        setHasActiveCohort(null);
        setMustChangePassword(null);
        passwordChangedRef.current = false;
        setLoading(false);
        return;
      }

      const nextProfile = await loadProfile(nextSession.user.id);
      if (!isMounted) return;
      setProfile(nextProfile);

      // Senha provisória: só aluno recebe senha de 6 números no convite.
      if (nextProfile?.role === 'aluno') {
        const { data: hasTemp, error: tempError } = await supabase.rpc('has_temp_password');
        if (!isMounted) return;
        // Em caso de erro, não prende o aluno fora do portal.
        setMustChangePassword(tempError ? false : hasTemp === true && !passwordChangedRef.current);
      } else {
        setMustChangePassword(false);
      }

      if (nextProfile) {
        await checkCohortAccess(nextSession.user.id, nextProfile.role);
        // Log portal access (one record per session init)
        const today = new Date().toISOString().split('T')[0];
        supabase.from('access_logs').insert({ user_id: nextSession.user.id, access_date: today } as any).then();
      }

      if (!isMounted) return;
      setLoading(false);
    };

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      void syncAuthState(nextSession);
    });

    void supabase.auth.getSession().then(({ data: { session: currentSession } }) => {
      void syncAuthState(currentSession);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const signOut = async () => {
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setHasActiveCohort(null);
    setMustChangePassword(null);
    passwordChangedRef.current = false;
  };

  const markPasswordChanged = () => {
    passwordChangedRef.current = true;
    setMustChangePassword(false);
  };

  const refreshProfile = async () => {
    if (session?.user) {
      const p = await loadProfile(session.user.id);
      setProfile(p);
      if (p) {
        await checkCohortAccess(session.user.id, p.role);
      }
    }
  };

  return (
    <AuthContext.Provider value={{ session, user: session?.user ?? null, profile, loading, hasActiveCohort, hasCompletedCohort, hasEligibleCompletion, mustChangePassword, markPasswordChanged, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
}
