import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/hooks/use-toast";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import ErrorNotice from "@/components/ErrorNotice";
import { friendlyError } from "@/lib/attemptLog";
import { Download, ExternalLink, CheckCircle, XCircle, Clock, ChevronLeft, ChevronRight, Search, Trash2, SkipForward } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

export interface HistoryEvent {
  id: string;
  created_at: string;
  event: string; // 'resubmitted' | 'reviewed'
  status_from: string | null;
  status_to: string | null;
  feedback: string | null;
  reviewed_at: string | null;
  file_name: string | null;
  actor?: { full_name: string | null; email: string } | null;
}

export interface ReviewSubmission {
  id: string;
  user_id: string;
  cohort_id: string;
  file_path: string;
  file_name: string;
  status: string;
  feedback: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  profiles?: { full_name: string | null; email: string } | null;
  reviewer?: { full_name: string | null; email: string } | null;
  cohorts?: { name: string } | null;
  history?: HistoryEvent[];
}

type Filter = "all" | "pending" | "resubmitted" | "approved" | "rejected";

// Reenvio depois de reprovação: o aluno já foi avaliado antes e mandou outro arquivo.
const rejectedResubmissions = (s: ReviewSubmission) =>
  (s.history || []).filter((h) => (h.event === "resubmitted" || h.event === "deleted") && h.status_from === "rejected");

const nameOf = (s: ReviewSubmission) => s.profiles?.full_name?.trim() || s.profiles?.email || "Aluno desconhecido";
const normalize = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const statusBadge = (status: string) => {
  switch (status) {
    case "approved": return <Badge className="bg-green-600"><CheckCircle className="w-3 h-3 mr-1" />Aprovado</Badge>;
    case "rejected": return <Badge variant="destructive"><XCircle className="w-3 h-3 mr-1" />Reprovado</Badge>;
    default: return <Badge variant="secondary"><Clock className="w-3 h-3 mr-1" />Pendente</Badge>;
  }
};

const dot = (status: string) =>
  status === "approved" ? "bg-green-600" : status === "rejected" ? "bg-destructive" : "bg-amber-500";

export default function TCCReviewPanel({
  submissions, userId, cohortName, onChanged,
}: {
  submissions: ReviewSubmission[];
  userId: string;
  cohortName?: string;
  onChanged: () => Promise<void> | void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [showDelete, setShowDelete] = useState(false);

  // Ordem alfabética (pt-BR, sem diferenciar acento/maiúscula).
  const sorted = useMemo(
    () => [...submissions].sort((a, b) => nameOf(a).localeCompare(nameOf(b), "pt-BR", { sensitivity: "base" })),
    [submissions],
  );

  const counts = useMemo(() => ({
    all: sorted.length,
    pending: sorted.filter((s) => s.status !== "approved" && s.status !== "rejected").length,
    resubmitted: sorted.filter((s) => s.status !== "approved" && s.status !== "rejected" && rejectedResubmissions(s).length > 0).length,
    approved: sorted.filter((s) => s.status === "approved").length,
    rejected: sorted.filter((s) => s.status === "rejected").length,
  }), [sorted]);

  const filtered = useMemo(() => {
    const q = normalize(search.trim());
    return sorted.filter((s) => {
      const st = s.status === "approved" ? "approved" : s.status === "rejected" ? "rejected" : "pending";
      if (filter === "resubmitted") {
        if (st !== "pending" || rejectedResubmissions(s).length === 0) return false;
      } else if (filter !== "all" && st !== filter) return false;
      if (!q) return true;
      return normalize(nameOf(s)).includes(q) || normalize(s.profiles?.email || "").includes(q);
    });
  }, [sorted, search, filter]);

  // Feedback salvo vem do banco; edição fica local até avaliar.
  useEffect(() => {
    setFeedbackMap((prev) => {
      const next = { ...prev };
      submissions.forEach((s) => { if (!(s.id in next)) next[s.id] = s.feedback || ""; });
      return next;
    });
  }, [submissions]);

  // Mantém um TCC selecionado: o primeiro pendente na primeira vez, depois o escolhido.
  useEffect(() => {
    if (filtered.length === 0) { setSelectedId(null); return; }
    if (selectedId && filtered.some((s) => s.id === selectedId)) return;
    setSelectedId((filtered.find((s) => s.status === "pending") || filtered[0]).id);
  }, [filtered, selectedId]);

  const index = filtered.findIndex((s) => s.id === selectedId);
  const current = index >= 0 ? filtered[index] : null;
  const isPending = current ? current.status !== "approved" && current.status !== "rejected" : false;

  const go = (delta: number) => {
    if (filtered.length === 0) return;
    const next = (index + delta + filtered.length) % filtered.length;
    setSelectedId(filtered[next].id);
    setErrorNotice(null);
  };

  const nextPendingId = (fromId: string) => {
    const list = filtered;
    const start = list.findIndex((s) => s.id === fromId);
    for (let i = 1; i <= list.length; i++) {
      const cand = list[(start + i) % list.length];
      if (cand.id !== fromId && cand.status === "pending") return cand.id;
    }
    return null;
  };

    const downloadName = (s: ReviewSubmission) => {
    const base = nameOf(s)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .toUpperCase();
    const ext = (s.file_name || s.file_path).match(/\.([A-Za-z0-9]{1,5})$/)?.[1]?.toLowerCase();
    return `TCC_${base || "ALUNO"}${ext ? `.${ext}` : ""}`;
  };

  const openFile = (sub: ReviewSubmission, download: boolean) => {
    const { data } = supabase.storage
      .from("course-files")
      .getPublicUrl(sub.file_path, download ? { download: downloadName(sub) } : undefined);
    window.open(data.publicUrl, "_blank");
  };
  
  const handleReview = async (status: "approved" | "rejected") => {
    if (!current || busy) return;
    const feedback = (feedbackMap[current.id] || "").trim();
    if (status === "rejected" && !feedback) {
      setErrorNotice("Para reprovar, escreva um feedback explicando o motivo. O aluno vê esse texto.");
      return;
    }
    setBusy(true);
    setErrorNotice(null);
    const nextId = nextPendingId(current.id);
    try {
      // Só altera se ninguém mexeu antes (outro professor ou reenvio do aluno).
      const { data, error } = await supabase
        .from("tcc_submissions")
        .update({ status, feedback: feedback || null, reviewed_by: userId, reviewed_at: new Date().toISOString() })
        .eq("id", current.id)
        .eq("status", current.status)
        .eq("file_path", current.file_path)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) {
        setErrorNotice("Este TCC foi alterado por outra pessoa (outro professor ou um reenvio do aluno) enquanto você estava nele. A lista foi atualizada; confira antes de decidir.");
        await onChanged();
        return;
      }
      toast({ title: status === "approved" ? `TCC de ${nameOf(current)} aprovado.` : `TCC de ${nameOf(current)} reprovado.` });
      await onChanged();
      if (nextId) setSelectedId(nextId);
    } catch (err: any) {
      setErrorNotice(friendlyError({ code: err?.code, message: err?.message }));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!current || busy) return;
    setBusy(true);
    try {
      // Primeiro o registro; só depois o arquivo (se o registro falhar, nada se perde).
      const { data, error } = await supabase.from("tcc_submissions").delete().eq("id", current.id).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Nenhum registro foi excluído (sem permissão ou já removido).");
      void supabase.storage.from("course-files").remove([current.file_path]).then(() => undefined, () => undefined);
      toast({ title: "TCC excluído." });
      setShowDelete(false);
      setSelectedId(null);
      await onChanged();
    } catch (err: any) {
      setShowDelete(false);
      setErrorNotice(friendlyError({ code: err?.code, message: err?.message }));
    } finally {
      setBusy(false);
    }
  };

  const filterButtons: { key: Filter; label: string }[] = [
    { key: "all", label: "Todos" },
    { key: "pending", label: "Pendentes" },
    { key: "resubmitted", label: "Reenvios" },
    { key: "approved", label: "Aprovados" },
    { key: "rejected", label: "Reprovados" },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">TCCs Enviados {cohortName && `— ${cohortName}`}</CardTitle>
      </CardHeader>
      <CardContent>
        {submissions.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nenhum TCC enviado ainda.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-[280px_1fr]">
            {/* Lista */}
            <div className="space-y-3 min-w-0">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar aluno por nome ou e-mail"
                  className="pl-8"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {filterButtons.map((f) => (
                  <Button
                    key={f.key}
                    type="button"
                    size="sm"
                    variant={filter === f.key ? "default" : "outline"}
                    onClick={() => setFilter(f.key)}
                    className="h-7 px-2 text-xs"
                  >
                    {f.label} ({counts[f.key]})
                  </Button>
                ))}
              </div>
              <div className="max-h-64 md:max-h-[560px] overflow-y-auto rounded-md border divide-y">
                {filtered.length === 0 ? (
                  <p className="p-3 text-sm text-muted-foreground">Nenhum aluno encontrado.</p>
                ) : (
                  filtered.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => { setSelectedId(s.id); setErrorNotice(null); }}
                      className={`w-full flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted/60 ${s.id === selectedId ? "bg-primary/10 font-medium" : ""}`}
                    >
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot(s.status)}`} aria-hidden />
                      <span className="truncate">{nameOf(s)}</span>
                      {rejectedResubmissions(s).length > 0 && (
                        <span className="ml-auto shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800" title="Reenviado após reprovação">
                          {rejectedResubmissions(s).length + 1}º envio
                        </span>
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>

            {/* Detalhe: um TCC por vez */}
            <div className="min-w-0 space-y-4">
              {!current ? (
                <p className="text-sm text-muted-foreground">Selecione um aluno na lista.</p>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1">
                      <Button type="button" size="icon" variant="outline" onClick={() => go(-1)} aria-label="Aluno anterior" disabled={filtered.length < 2}>
                        <ChevronLeft className="w-4 h-4" />
                      </Button>
                      <span className="px-2 text-sm text-muted-foreground">{index + 1} de {filtered.length}</span>
                      <Button type="button" size="icon" variant="outline" onClick={() => go(1)} aria-label="Próximo aluno" disabled={filtered.length < 2}>
                        <ChevronRight className="w-4 h-4" />
                      </Button>
                    </div>
                    <Button
                      type="button" size="sm" variant="ghost" className="gap-1"
                      onClick={() => { const id = nextPendingId(current.id); if (id) setSelectedId(id); }}
                      disabled={!nextPendingId(current.id)}
                    >
                      <SkipForward className="w-4 h-4" /> Próximo pendente
                    </Button>
                  </div>

                  <ErrorNotice message={errorNotice} onClose={() => setErrorNotice(null)} />

                  <div className="rounded-lg border bg-muted/30 p-4 space-y-4">
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div className="min-w-0">
                        <p className="font-semibold">{nameOf(current)}</p>
                        <p className="text-xs text-muted-foreground break-all">{current.profiles?.email}</p>
                        <p className="text-xs text-muted-foreground">
                          Turma: {current.cohorts?.name || "—"} · Enviado em {format(new Date(current.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                        </p>
                      </div>
                      {statusBadge(current.status)}
                    </div>

                    {rejectedResubmissions(current).length > 0 && (
                      <div className="rounded-md border border-amber-400/60 bg-amber-50 p-3 text-sm text-amber-900">
                        <p className="font-semibold">
                          Reenvio: este é o {rejectedResubmissions(current).length + 1}º envio deste aluno.
                        </p>
                        <p className="text-xs">Ele já foi reprovado antes. Veja o histórico abaixo para conferir se o feedback anterior foi atendido.</p>
                      </div>
                    )}

                    {!isPending && (
                      <p className="text-xs text-muted-foreground">
                        {current.status === "approved" ? "Aprovado" : "Reprovado"}
                        {current.reviewer ? ` por ${current.reviewer.full_name || current.reviewer.email}` : ""}
                        {current.reviewed_at ? ` em ${format(new Date(current.reviewed_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}` : ""}.
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium break-all">{current.file_name}</span>
                      <Button size="sm" variant="outline" className="gap-1" onClick={() => openFile(current, false)}>
                        <ExternalLink className="w-3 h-3" /> Abrir
                      </Button>
                      <Button size="sm" variant="outline" className="gap-1" onClick={() => openFile(current, true)}>
                        <Download className="w-3 h-3" /> Baixar
                      </Button>
                    </div>

                    {(current.history || []).length > 0 && (
                      <div className="space-y-2">
                        <p className="text-sm font-medium">Histórico deste aluno</p>
                        <ol className="space-y-2 border-l-2 pl-3">
                          {(current.history || []).map((h) => {
                            if (h.event === "deleted") {
                              return (
                                <li key={h.id} className="text-xs">
                                  O envio ({h.file_name || "arquivo"}) foi excluído em {format(new Date(h.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                                  {h.status_from === "rejected" ? <span className="block text-muted-foreground">Estava reprovado{h.feedback ? <>: “{h.feedback}”</> : "."}</span> : null}
                                </li>
                              );
                            }
                            const who = h.actor ? h.actor.full_name || h.actor.email : "—";
                            const when = format(new Date(h.reviewed_at && h.event === "resubmitted" ? h.reviewed_at : h.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR });
                            if (h.event === "resubmitted") {
                              const evaluated = h.status_from === "approved" || h.status_from === "rejected";
                              return (
                                <li key={h.id} className="text-xs">
                                  {evaluated ? (
                                    <>
                                      <span className="font-medium">{h.status_from === "rejected" ? "Reprovado" : "Aprovado"}</span> por {who} em {when}
                                      {h.feedback ? <span className="block text-muted-foreground">Feedback: “{h.feedback}”</span> : <span className="block text-muted-foreground">Sem feedback.</span>}
                                      <span className="block text-muted-foreground">Depois o aluno enviou outro arquivo em {format(new Date(h.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}.</span>
                                    </>
                                  ) : (
                                    <>O aluno trocou o arquivo antes de ser avaliado, em {format(new Date(h.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}.</>
                                  )}
                                </li>
                              );
                            }
                            return (
                              <li key={h.id} className="text-xs">
                                <span className="font-medium">{h.status_to === "approved" ? "Aprovado" : h.status_to === "rejected" ? "Reprovado" : "Voltou para pendente"}</span> por {who} em {when}
                                {h.status_from && h.status_from !== "pending" ? <span className="text-muted-foreground"> (antes: {h.status_from === "approved" ? "aprovado" : "reprovado"})</span> : null}
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    )}

                    <div>
                      <Label className="text-sm">
                        Feedback {" "}
                        <span className="text-xs text-muted-foreground">(obrigatório para reprovar; opcional para aprovar)</span>
                      </Label>
                      <Textarea
                        rows={5}
                        value={feedbackMap[current.id] ?? ""}
                        onChange={(e) => setFeedbackMap((prev) => ({ ...prev, [current.id]: e.target.value }))}
                        placeholder="Escreva um feedback para o aluno..."
                        className="mt-1"
                      />
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <Button onClick={() => handleReview("approved")} disabled={busy} size="lg" className="sm:flex-1 gap-2 bg-green-600 hover:bg-green-700">
                        <CheckCircle className="w-4 h-4" /> {isPending ? "Aprovar" : "Alterar para Aprovado"}
                      </Button>
                      <Button onClick={() => handleReview("rejected")} disabled={busy} size="lg" variant="destructive" className="sm:flex-1 gap-2">
                        <XCircle className="w-4 h-4" /> {isPending ? "Reprovar" : "Alterar para Reprovado"}
                      </Button>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <Button size="sm" variant="ghost" className="text-destructive gap-1" onClick={() => setShowDelete(true)} disabled={busy}>
                      <Trash2 className="w-3 h-3" /> Excluir este TCC
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </CardContent>

      <AlertDialog open={showDelete} onOpenChange={setShowDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir o TCC de {current ? nameOf(current) : ""}?</AlertDialogTitle>
            <AlertDialogDescription>
              O arquivo e o registro serão removidos e o aluno terá de enviar de novo. Essa ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2">
            <AlertDialogAction onClick={(e) => { e.preventDefault(); void handleDelete(); }} disabled={busy} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {busy ? "Excluindo..." : "Sim, excluir"}
            </AlertDialogAction>
            <AlertDialogCancel disabled={busy}>Cancelar</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
