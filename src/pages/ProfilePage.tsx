import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Bell, Camera, Check, Loader2, LogOut } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { supabase } from "@/integrations/supabase/client";
import { PageBody } from "@/components/layout/PageHeader";
import { AccessInput, PasswordInput } from "@/pages/acesso/AccessLayout";
import { deviceLabel, usePushNotifications } from "@/hooks/usePushNotifications";
import { lessonHasPassed } from "@/lib/cohortDateUtils";
import { ddmm } from "@/lib/ptDates";
import { cn } from "@/lib/utils";
import { prepareAvatar } from "@/lib/avatarImage";

const fullDate = (d: string) => {
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
};
const digits = (s: string) => s.replace(/\D/g, "");
/** (51) 99999-0000 enquanto digita */
function maskPhone(v: string) {
  const d = digits(v).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/* ── Fatos da turma no topo (só aluno) ────────────────────────────── */

function useCohortFacts(enabled: boolean) {
  const { selectedCohort } = useCohort();
  const [facts, setFacts] = useState<{ start: string; end: string; endLabel: string; module: string | null } | null>(null);
  useEffect(() => {
    if (!enabled || !selectedCohort) return;
    const c = selectedCohort;
    void (async () => {
      const [evRes, lesRes] = await Promise.all([
        supabase.from("calendar_events").select("event_date").eq("event_type", "formatura").eq("cohort_id", c.id).limit(1).maybeSingle(),
        supabase.from("lessons").select("module_id, scheduled_date, start_time, end_time, event_type, modules(order_index)").gte("scheduled_date", c.start_date).lte("scheduled_date", c.end_date),
      ]);
      const lessons = (lesRes.data || []) as unknown as {
        module_id: string | null;
        scheduled_date: string | null;
        start_time: string | null;
        end_time: string | null;
        event_type: string | null;
        modules: { order_index: number | null } | null;
      }[];
      const order = new Map<string, number>();
      lessons.forEach((l) => l.module_id && order.set(l.module_id, l.modules?.order_index ?? 999));
      const mods = [...order.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
      const next = lessons
        .filter((l) => l.module_id && l.event_type !== "aula_especial" && !lessonHasPassed(l))
        .sort((a, b) => (a.scheduled_date! < b.scheduled_date! ? -1 : 1))[0];
      const idx = next ? mods.indexOf(next.module_id!) + 1 : mods.length;
      setFacts({
        start: fullDate(c.start_date),
        end: fullDate(evRes.data?.event_date || c.end_date),
        endLabel: evRes.data ? "Formatura" : "Término",
        module: mods.length ? `${idx} de ${mods.length}` : null,
      });
    })();
  }, [enabled, selectedCohort]);
  return facts;
}

/* ── Página ───────────────────────────────────────────────────────── */

export default function ProfilePage() {
  const { user, profile, refreshProfile, signOut, markPasswordChanged } = useAuth();
  const { isImpersonating } = useImpersonation();
  const { selectedCohort, cohorts } = useCohort();
  const isStudent = profile?.role === "aluno";
  // Gestão: acesso, turmas e desde quando (no lugar dos fatos da turma do aluno).
  const staffFacts = !isStudent && profile
    ? ([
        ["Acesso", profile.is_super_admin ? "Admin principal" : profile.role === "admin" ? "Admin" : "Professor"],
        ["Turmas", cohorts.length ? `${cohorts.length} ${cohorts.length === 1 ? "turma" : "turmas"} · ${cohorts.filter((c) => c.is_active).length} ativa${cohorts.filter((c) => c.is_active).length === 1 ? "" : "s"}` : "—"],
        ["Na gestão desde", profile.created_at ? `${profile.created_at.slice(5, 7)}/${profile.created_at.slice(0, 4)}` : "—"],
      ] as const)
    : null;
  const facts = useCohortFacts(isStudent);
  const push = usePushNotifications();
  const photo = useRef<HTMLInputElement>(null);

  const original = { name: profile?.full_name || "", phone: maskPhone(profile?.phone || "") };
  const [name, setName] = useState(original.name);
  const [phone, setPhone] = useState(original.phone);
  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [pwSaving, setPwSaving] = useState(false);
  const [pwTried, setPwTried] = useState(false);
  const [pwDone, setPwDone] = useState(false);

  useEffect(() => {
    setName(profile?.full_name || "");
    setPhone(maskPhone(profile?.phone || ""));
  }, [profile?.full_name, profile?.phone]);

  const dirty = name.trim() !== original.name.trim() || digits(phone) !== digits(original.phone);
  const initials = (profile?.full_name || profile?.email || "?")
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0])
    .filter((_, i, a) => i === 0 || i === a.length - 1)
    .join("")
    .toUpperCase();

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (!name.trim()) {
      setNameError(true);
      return;
    }
    setSaving(true);
    const { error } = await supabase.from("profiles").update({ full_name: name.trim(), phone: digits(phone) || null }).eq("id", user.id);
    setSaving(false);
    if (error) {
      toast.error("Não foi possível salvar", { description: error.message });
      return;
    }
    await refreshProfile();
    toast.success("Dados salvos");
  }

  async function uploadPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !user) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Escolha uma imagem (JPG ou PNG).");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast.error("A foto tem mais de 20 MB. Escolha uma menor.");
      return;
    }
    setUploading(true);
    try {
      // Recorta no centro e reduz para 320 px; se o navegador não conseguir
      // (formato que ele não lê), envia a original, desde que caiba em 5 MB.
      let body: Blob = file;
      let ext = (file.name.split(".").pop() || "jpg").toLowerCase();
      try {
        body = await prepareAvatar(file);
        ext = "jpg";
      } catch {
        if (file.size > 5 * 1024 * 1024) throw new Error("Não foi possível reduzir esta foto. Escolha uma JPG ou PNG de até 5 MB.");
      }
      const path = `${user.id}/avatar.${ext}`;
      const { data: existing } = await supabase.storage.from("avatars").list(user.id);
      if (existing?.length) await supabase.storage.from("avatars").remove(existing.map((f) => `${user.id}/${f.name}`));
      const { error: upErr } = await supabase.storage
        .from("avatars")
        .upload(path, body, { upsert: true, contentType: body.type || file.type });
      if (upErr) throw upErr;
      const { data } = supabase.storage.from("avatars").getPublicUrl(path);
      const { error } = await supabase.from("profiles").update({ avatar_url: `${data.publicUrl}?t=${Date.now()}` }).eq("id", user.id);
      if (error) throw error;
      await refreshProfile();
      toast.success("Foto atualizada");
    } catch (err) {
      toast.error("Não foi possível enviar a foto", { description: (err as Error).message });
    } finally {
      setUploading(false);
    }
  }

  const strength = pw.length === 0 ? 0 : pw.length < 6 ? 1 : pw.length >= 10 && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw) ? 3 : 2;
  const pwMismatch = pw2.length > 0 && pw !== pw2;

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setPwTried(true);
    if (pw.length < 6 || pw !== pw2) return;
    setPwSaving(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) {
      setPwSaving(false);
      toast.error("Não foi possível alterar a senha", {
        description: /same|different/i.test(error.message) ? "A nova senha precisa ser diferente da atual." : error.message,
      });
      return;
    }
    // A senha provisória (se ainda existir) deixa de valer e some da lista da gestão.
    const { error: clearError } = await supabase.functions.invoke("clear-temp-password");
    if (clearError) console.error("Falha ao limpar a senha provisória:", clearError);
    markPasswordChanged();
    setPwSaving(false);
    setPw("");
    setPw2("");
    setPwTried(false);
    setPwDone(true);
    toast.success("Senha alterada", { description: "Use a nova senha no próximo acesso." });
  }

  const card = "flex flex-col gap-[18px] rounded-xl border border-border bg-card px-5 py-6 sm:px-8 sm:py-7";
  const label = "text-[13.5px] font-medium";
  const help = "text-[12.5px] leading-normal text-muted-foreground";

  return (
    <PageBody>
      {/* Cabeçalho */}
      <section className="flex flex-col gap-6 rounded-xl border border-border bg-card px-5 py-6 sm:flex-row sm:items-center sm:gap-7 sm:px-8 sm:py-7">
        <div className="relative shrink-0 self-start sm:self-auto">
          {profile?.avatar_url ? (
            <img src={profile.avatar_url} alt="" className="h-[88px] w-[88px] rounded-full object-cover sm:h-[104px] sm:w-[104px]" />
          ) : (
            <span className="flex h-[88px] w-[88px] items-center justify-center rounded-full bg-gold text-[34px] font-light tracking-[-0.025em] text-sidebar sm:h-[104px] sm:w-[104px] sm:text-[40px]">
              {initials}
            </span>
          )}
          <button
            type="button"
            onClick={() => photo.current?.click()}
            disabled={uploading || isImpersonating}
            aria-label="Trocar foto"
            className="absolute -bottom-0.5 -right-0.5 flex h-[38px] w-[38px] items-center justify-center rounded-full border-[3px] border-card bg-primary text-white transition-colors hover:bg-[#172440] disabled:opacity-70"
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          </button>
          <input ref={photo} type="file" accept="image/*" className="hidden" onChange={uploadPhoto} />
        </div>
        <div className="flex min-w-0 flex-grow flex-col gap-1.5">
          <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">Meu perfil</span>
          <h1 className="m-0 break-words text-[30px] font-light leading-[1.05] tracking-[-0.03em] md:text-[44px]">{profile?.full_name || profile?.email}</h1>
          <span className="text-[14.5px] text-ink-3">
            {isStudent ? selectedCohort?.name || "Aluno" : profile?.role === "admin" ? "Gestão · administração" : "Gestão · professor"}
          </span>
        </div>
        {((isStudent && facts) || staffFacts) && (
          <dl className="m-0 grid shrink-0 grid-cols-3 rounded-[10px] border border-border">
            {(
              staffFacts ??
              ([
                ["Início", facts!.start],
                [facts!.endLabel, facts!.end],
                ["Módulo atual", facts!.module ?? "—"],
              ] as const)
            ).map(([dt, dd], i) => (
              <div key={dt} className={cn("flex flex-col gap-1 px-3.5 py-3.5 sm:px-5", i > 0 && "border-l border-border")}>
                <dt className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground sm:text-[10.5px]">{dt}</dt>
                <dd className="m-0 text-sm font-medium sm:text-[15px]">{dd}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
          {/* Dados pessoais */}
          <form onSubmit={saveProfile} className={card} noValidate>
            <h2 className="m-0 text-[19px] font-semibold">Dados pessoais</h2>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="p-name" className={label}>
                Nome completo
              </label>
              <AccessInput
                id="p-name"
                value={name}
                invalid={nameError}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameError(false);
                }}
                autoComplete="name"
              />
              {nameError ? (
                <span className="text-[12.5px] text-destructive">Informe seu nome.</span>
              ) : (
                <span className={help}>
                  {isStudent
                    ? "É assim que ele aparece para a coordenação e na lista de formandos."
                    : "É assim que ele aparece na gestão, nos avisos e nas avaliações de TCC."}
                </span>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="p-phone" className={label}>
                Telefone (WhatsApp)
              </label>
              <AccessInput
                id="p-phone"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(maskPhone(e.target.value))}
                placeholder="(51) 99999-0000"
                autoComplete="tel-national"
              />
              {!isStudent && <span className={help}>Só a coordenação vê. Os alunos não têm acesso ao seu telefone.</span>}
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="p-email" className={label}>
                E-mail
              </label>
              <AccessInput id="p-email" value={profile?.email || ""} disabled className="bg-subtle text-ink-3" />
              <span className={help}>É o seu login. Para trocar, fale com {isStudent ? "a coordenação" : "outro admin"}.</span>
            </div>
            <div className="flex gap-2.5 pt-1">
              <button
                type="submit"
                disabled={!dirty || saving || isImpersonating}
                className="flex h-11 items-center gap-2 rounded-lg bg-primary px-[18px] text-sm font-medium text-primary-foreground transition-colors hover:bg-[#172440] disabled:opacity-50"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Salvar alterações
              </button>
              {dirty && !saving && (
                <button
                  type="button"
                  onClick={() => {
                    setName(original.name);
                    setPhone(original.phone);
                    setNameError(false);
                  }}
                  className="h-11 rounded-lg border border-input bg-card px-4 text-sm text-ink-2 transition-colors hover:bg-secondary"
                >
                  Descartar
                </button>
              )}
            </div>
          </form>

          {/* Senha */}
          <form onSubmit={changePassword} className={card} noValidate>
            <h2 className="m-0 text-[19px] font-semibold">Alterar senha</h2>
            <div className="flex flex-col gap-2">
              <PasswordInput
                id="p-pw"
                label="Nova senha"
                value={pw}
                onChange={(v) => {
                  setPw(v);
                  setPwDone(false);
                }}
                invalid={pwTried && pw.length < 6}
                autoComplete="new-password"
              />
              {strength > 0 && (
                <div className="flex items-center gap-2.5">
                  <div className="grid flex-grow grid-cols-3 gap-1">
                    {[1, 2, 3].map((i) => (
                      <span
                        key={i}
                        className={cn(
                          "h-1 rounded-sm",
                          i > strength ? "bg-[#ECE9E1]" : strength === 1 ? "bg-destructive-mid" : strength === 2 ? "bg-gold" : "bg-primary",
                        )}
                      />
                    ))}
                  </div>
                  <span className="w-20 text-right font-mono text-[11px] text-muted-foreground">{["", "Muito curta", "Boa", "Forte"][strength]}</span>
                </div>
              )}
            </div>
            <div className="flex flex-col gap-1.5">
              <PasswordInput id="p-pw2" label="Confirmar nova senha" value={pw2} onChange={setPw2} invalid={pwMismatch} autoComplete="new-password" />
              <span className={cn("text-[12.5px]", pwMismatch || (pwTried && pw.length < 6) ? "text-destructive" : "text-muted-foreground")}>
                {pwMismatch ? "As senhas não são iguais." : pwTried && pw.length < 6 ? "Use pelo menos 6 caracteres." : "Pelo menos 6 caracteres. Misture letras, números e símbolos para uma senha forte."}
              </span>
            </div>
            {pwDone ? (
              <span className="flex h-11 animate-in zoom-in-95 items-center gap-2 self-start rounded-lg bg-[#E6EAF2] px-4 text-sm font-medium text-primary">
                <Check className="h-4 w-4" strokeWidth={2.4} />
                Senha alterada
              </span>
            ) : (
              <button
                type="submit"
                disabled={pwSaving || !pw || isImpersonating}
                className="flex h-11 items-center gap-2 self-start rounded-lg border border-primary bg-card px-[18px] text-sm font-medium text-primary transition-colors hover:bg-secondary disabled:opacity-50"
              >
                {pwSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                Alterar senha
              </button>
            )}
          </form>
        </div>

        <div className="flex min-w-0 flex-col gap-6">
          {/* Notificações: só o aluno recebe; a gestão vê as pendências no Painel da turma. */}
          {!isStudent ? (
            <section className={card}>
              <h2 className="m-0 text-[19px] font-semibold">Notificações</h2>
              <span className="text-[13.5px] leading-normal text-ink-3">
                A gestão ainda não recebe notificações no celular. As pendências (TCC aguardando avaliação, questionário que falta criar, alunos em
                risco) aparecem no Painel da turma.
              </span>
            </section>
          ) : (
          <section className={card} aria-labelledby="p-notif">
            <span className="flex flex-col gap-1">
              <h2 id="p-notif" className="m-0 text-[19px] font-semibold">
                Notificações
              </h2>
              <span className="text-[13.5px] leading-normal text-ink-3">
                Registro de presença aberto, questionário liberado, prazos chegando e avisos novos.
              </span>
            </span>

            <div className="flex flex-col gap-3.5 rounded-[10px] border border-border px-[18px] py-4">
              <div className="flex items-start justify-between gap-3">
                <span className="flex flex-col gap-0.5">
                  <span className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-muted-foreground">Este aparelho</span>
                  <span className="text-[14.5px] font-medium">{deviceLabel()}</span>
                </span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2.5 py-1 font-mono text-[11px]",
                    push.subscribed ? "bg-[#E6EAF2] text-primary" : "bg-secondary text-ink-3",
                  )}
                >
                  {push.subscribed ? "Ativadas" : "Desativadas"}
                </span>
              </div>
              {push.needsInstall ? (
                <p className="m-0 text-[13.5px] leading-normal text-ink-3">
                  No iPhone, as notificações só funcionam com o portal instalado: toque em Compartilhar e depois em “Adicionar à Tela de Início”.
                  Depois, abra o portal pelo ícone e volte aqui.
                </p>
              ) : !push.supported ? (
                <p className="m-0 text-[13.5px] leading-normal text-ink-3">Este navegador não recebe notificações. Tente pelo Chrome, Edge, Firefox ou Safari atualizados.</p>
              ) : push.permission === "denied" ? (
                <p className="m-0 text-[13.5px] leading-normal text-ink-3">
                  As notificações do portal estão bloqueadas neste navegador. Libere nas configurações do site (ícone ao lado do endereço) e recarregue a página.
                </p>
              ) : push.subscribed ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void push.test().then((ok) => !ok && toast.error("Não foi possível mostrar a notificação de teste."))}
                    className="flex h-10 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 transition-colors hover:bg-secondary"
                  >
                    <Bell className="h-3.5 w-3.5" />
                    Enviar teste
                  </button>
                  <button
                    type="button"
                    onClick={() => void push.unsubscribe()}
                    disabled={push.loading}
                    className="h-10 rounded-lg px-3.5 text-[13.5px] text-ink-3 transition-colors hover:bg-secondary disabled:opacity-60"
                  >
                    Desativar
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => void push.subscribe()}
                    disabled={push.loading}
                    className="flex h-11 items-center gap-2 self-start rounded-lg bg-primary px-[18px] text-sm font-medium text-primary-foreground transition-colors hover:bg-[#172440] disabled:opacity-70"
                  >
                    {push.loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />}
                    Ativar neste aparelho
                  </button>
                  <span className={help}>
                    O navegador vai perguntar se você permite notificações. Clique em <strong className="font-semibold text-ink-2">Permitir</strong>.
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[13.5px] font-semibold">Outros aparelhos com notificações</span>
              {push.others.length === 0 ? (
                <span className="text-[13.5px] text-ink-4">Nenhum outro aparelho.</span>
              ) : (
                push.others.map((d, i) => (
                  <div key={d.endpoint} className={cn("flex items-center gap-3 py-2.5", i > 0 && "border-t border-line-soft")}>
                    <span className="flex min-w-0 flex-grow flex-col gap-0.5">
                      <span className="truncate text-sm font-medium">{d.label}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        Ativado em {ddmm(new Date(d.created_at))}
                        {d.last_used_at ? ` · última notificação em ${ddmm(new Date(d.last_used_at))}` : ""}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void push.removeOther(d.endpoint).then(() => toast("Aparelho desligado", { description: d.label }))}
                      disabled={isImpersonating}
                      className="h-9 shrink-0 rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 transition-colors hover:bg-secondary"
                    >
                      Desligar
                    </button>
                  </div>
                ))
              )}
            </div>
            <p className="m-0 text-[12.5px] leading-normal text-muted-foreground">
              Cada aparelho é ativado separado. No iPhone, as notificações só funcionam com o portal instalado na tela inicial. No computador,
              chegam enquanto o navegador estiver aberto.
            </p>
          </section>
          )}

          {/* Sair */}
          {!isImpersonating && (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-dashed border-[#D2CCBE] px-5 py-4 sm:px-6">
              <span className="text-sm text-ink-3">Usando um computador compartilhado?</span>
              <button
                type="button"
                onClick={() => void signOut()}
                className="flex h-10 shrink-0 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 transition-colors hover:bg-secondary"
              >
                <LogOut className="h-4 w-4" />
                Sair da conta
              </button>
            </div>
          )}
        </div>
      </section>
    </PageBody>
  );
}
