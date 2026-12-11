import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { Session, User } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { computeCompletion, latestClosedCohort } from '@/lib/completion';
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

    // Sem turma ativa: se tem turma encerrada, vê se cumpriu os critérios
    // (Conclusão) ou não (Turma encerrada). Mesma conta de src/lib/completion.
    if (!active) {
      const closed = await latestClosedCohort(userId);
      setHasCompletedCohort(!!closed);
      setHasEligibleCompletion(closed ? (await computeCompletion(userId, closed)).eligible : false);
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
