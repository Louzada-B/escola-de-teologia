import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import ErrorNotice from "@/components/ErrorNotice";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { logActivityAttempt, flushAttemptQueue, friendlyError, newAttemptId } from "@/lib/attemptLog";
import { toast } from "@/hooks/use-toast";
import { Upload, FileText, Download, Clock, CheckCircle, CheckCircle2, XCircle, AlertCircle, Info, Loader2, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

interface TCCSettings {
  id: string;
  accept_from: string | null;
  deadline: string | null;
  template_path: string | null;
  template_name: string | null;
  instructions: string | null;
}

interface TCCSubmission {
  id: string;
  file_path: string;
  file_name: string;
  status: string;
  feedback: string | null;
  created_at: string;
  updated_at: string;
}

export default function TCCPage() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const [studentCohortId, setStudentCohortId] = useState<string | null>(null);
  const [settings, setSettings] = useState<TCCSettings | null>(null);
  const [submission, setSubmission] = useState<TCCSubmission | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<{ fileName: string; at: Date; replaced: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    void flushAttemptQueue(user.id);
    logActivityAttempt({ userId: user.id, kind: "view", cohortId: selectedCohort?.id, outcome: "tcc_page" });
  }, [user?.id]);

  // Avisa o aluno se tentar fechar a aba no meio do envio.
  useEffect(() => {
    if (!uploading) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [uploading]);

  useEffect(() => {
    fetchData();
  }, [selectedCohort]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const { data: settingsData } = await supabase
        .from("tcc_settings")
        .select("*")
        .limit(1)
        .maybeSingle();
      setSettings(settingsData as TCCSettings | null);

      if (user) {
        // Resolve o cohort_id: para alunos busca direto em cohort_students
        // para admin/professor usa selectedCohort do contexto
        let cohortId = selectedCohort?.id ?? null;
        if (!cohortId) {
          const { data: cs } = await supabase
            .from("cohort_students")
            .select("cohort_id")
            .eq("user_id", user.id)
            .limit(1)
            .maybeSingle();
          cohortId = (cs as any)?.cohort_id ?? null;
        }
        setStudentCohortId(cohortId);

        if (cohortId) {
          const { data: subData } = await supabase
            .from("tcc_submissions")
            .select("*")
            .eq("user_id", user.id)
            .eq("cohort_id", cohortId)
            .maybeSingle();
          setSubmission(subData as TCCSubmission | null);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const now = new Date();
  const acceptFrom = settings?.accept_from ? new Date(settings.accept_from) : null;
  const deadline = settings?.deadline ? new Date(settings.deadline) : null;
  const isOpen = acceptFrom && deadline && now >= acceptFrom && now <= deadline;
  const isBeforeOpen = acceptFrom && now < acceptFrom;
  const isAfterDeadline = deadline && now > deadline;


  const formatSize = (bytes: number) =>
    bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

  const log = (outcome: string, attemptId: string, err?: { code?: string; message?: string } | null) =>
    logActivityAttempt({
      userId: user?.id,
      kind: "tcc",
      refId: submission?.id ?? null,
      cohortId: studentCohortId,
      attemptId,
      outcome,
      errorMessage: err ? `${err.code ?? ""} ${err.message ?? ""}` : null,
    });

  // 1) Escolher o arquivo só valida e mostra a prévia. Nada é enviado ainda.
  const handleFileChosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    setErrorNotice(null);
    setSuccessNotice(null);
    if (!file) return;

    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setSelectedFile(null);
      setErrorNotice("Esse arquivo não é um PDF. Salve ou exporte o seu TCC em PDF e escolha o arquivo de novo.");
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setSelectedFile(null);
      setErrorNotice(`O arquivo tem ${formatSize(file.size)} e o máximo é 20 MB. Reduza o tamanho do PDF e tente de novo.`);
      return;
    }
    setSelectedFile(file);
  };

  // 2) Enviar só acontece ao clicar no botão "Enviar TCC".
  const handleSend = async () => {
    if (!selectedFile || !user || uploading) return;
    const file = selectedFile;
    const cohortId = studentCohortId ?? selectedCohort?.id;
    if (!cohortId) {
      setErrorNotice("Não foi possível identificar a sua turma. Saia do portal, entre de novo e tente outra vez.");
      return;
    }

    const attemptId = newAttemptId();
    log("started", attemptId);
    setErrorNotice(null);
    setSuccessNotice(null);
    setUploading(true);

    const sanitized = file.name
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `tcc/${user.id}/${crypto.randomUUID()}_${sanitized}`;
    const oldPath = submission?.file_path ?? null;
    let uploaded = false;

    try {
      const { error: uploadError } = await supabase.storage.from("course-files").upload(path, file);
      if (uploadError) throw uploadError;
      uploaded = true;

      // O registro no banco é atualizado ANTES de apagar o arquivo antigo:
      // se algo falhar aqui, o aluno continua com o envio anterior intacto.
      if (submission) {
        const { data: updated, error } = await supabase
          .from("tcc_submissions")
          .update({ file_path: path, file_name: file.name, status: "pending", feedback: null, reviewed_by: null, reviewed_at: null, updated_at: new Date().toISOString() })
          .eq("id", submission.id)
          .select("id");
        if (error) throw error;
        // Sem erro mas nenhuma linha alterada = o TCC já foi avaliado (outra aba/tela antiga).
        if (!updated || updated.length === 0) throw new Error("__locked__");
      } else {
        const { error } = await supabase
          .from("tcc_submissions")
          .insert({ user_id: user.id, cohort_id: cohortId, file_path: path, file_name: file.name });
        if (error) throw error;
      }

      if (oldPath) {
        // Limpeza do arquivo antigo; se falhar, não atrapalha o aluno.
        void supabase.storage.from("course-files").remove([oldPath]).then(() => undefined, () => undefined);
      }

      log("success", attemptId);
      setSuccessNotice({ fileName: file.name, at: new Date(), replaced: !!submission });
      setSelectedFile(null);
      await fetchData();
    } catch (err: any) {
      if (uploaded) {
        // O banco não foi atualizado: remove o arquivo novo que ficou órfão.
        void supabase.storage.from("course-files").remove([path]).then(() => undefined, () => undefined);
      }
      log("error", attemptId, { code: err?.code ?? err?.statusCode, message: err?.message });
      if (err?.message === "__locked__") {
        setErrorNotice("O seu TCC já foi avaliado e não pode mais ser alterado. Atualize a página para ver o resultado. O envio anterior continua salvo.");
        void fetchData();
      } else {
        setErrorNotice(
          friendlyError({ code: err?.code ?? err?.statusCode, message: err?.message }) +
            (submission ? " O seu envio anterior continua salvo." : "")
        );
      }
    } finally {
      setUploading(false);
    }
  };

  // Exclusão do envio (enquanto o prazo está aberto e o TCC não foi aprovado).
  const handleDelete = async () => {
    if (!submission || deleting) return;
    const attemptId = newAttemptId();
    log("delete_started", attemptId);
    setDeleting(true);
    setErrorNotice(null);
    setSuccessNotice(null);
    try {
      const { data: removed, error } = await supabase.from("tcc_submissions").delete().eq("id", submission.id).select("id");
      if (error) throw error;
      if (!removed || removed.length === 0) throw new Error("__locked__");
      void supabase.storage.from("course-files").remove([submission.file_path]).then(() => undefined, () => undefined);
      log("deleted", attemptId);
      setSubmission(null);
      setSelectedFile(null);
      setShowDeleteConfirm(false);
      toast({ title: "Envio excluído" });
      await fetchData();
    } catch (err: any) {
      log("delete_error", attemptId, { code: err?.code, message: err?.message });
      setShowDeleteConfirm(false);
      if (err?.message === "__locked__") {
        setErrorNotice("O seu TCC já foi avaliado e não pode mais ser excluído. Atualize a página para ver o resultado.");
        void fetchData();
      } else {
        setErrorNotice(friendlyError({ code: err?.code, message: err?.message }));
      }
    } finally {
      setDeleting(false);
    }
  };

  const downloadTemplate = async () => {
    if (!settings?.template_path) return;
    const { data } = supabase.storage.from("course-files").getPublicUrl(settings.template_path);
    window.open(`${data.publicUrl}?download`, "_blank");
  };

  const downloadMyTcc = async () => {
    if (!submission?.file_path) return;
    const { data } = supabase.storage.from("course-files").getPublicUrl(submission.file_path);
    window.open(`${data.publicUrl}?download`, "_blank");
  };

  const statusBadge = (status: string) => {
    switch (status) {
      case "approved": return <Badge className="bg-green-600"><CheckCircle className="w-3 h-3 mr-1" />Aprovado</Badge>;
      case "rejected": return <Badge variant="destructive"><XCircle className="w-3 h-3 mr-1" />Reprovado</Badge>;
      default: return <Badge variant="secondary"><Clock className="w-3 h-3 mr-1" />Em análise</Badge>;
    }
  };

  const canChange = !!isOpen && (!submission || submission.status === "pending" || submission.status === "rejected");

  const timeline = (status: string) => {
    const done = status === "approved" || status === "rejected";
    const steps = [
      { label: "Enviado", state: "done" as const },
      { label: "Em análise", state: done ? ("done" as const) : ("current" as const) },
      { label: status === "approved" ? "Aprovado" : status === "rejected" ? "Reprovado" : "Resultado", state: done ? ("done" as const) : ("todo" as const) },
    ];
    return (
      <ol className="flex items-center gap-2 text-xs sm:text-sm" aria-label="Andamento do envio">
        {steps.map((st, i) => (
          <li key={st.label} className="flex items-center gap-2">
            <span className={`flex items-center gap-1 font-medium ${st.state === "todo" ? "text-muted-foreground" : st.state === "current" ? "text-amber-600" : status === "rejected" && i === 2 ? "text-destructive" : "text-green-600"}`}>
              {st.state === "done" ? <CheckCircle2 className="w-4 h-4" /> : st.state === "current" ? <Clock className="w-4 h-4" /> : <span className="inline-block w-4 h-4 rounded-full border border-current" />}
              {st.label}
            </span>
            {i < steps.length - 1 && <span className="h-px w-4 sm:w-8 bg-border" />}
          </li>
        ))}
      </ol>
    );
  };

  if (loading) return <div className="page-container"><p className="text-muted-foreground">Carregando...</p></div>;

  return (
    <div className="page-container space-y-4 sm:space-y-6 px-3 sm:px-6">
      <h1 className="section-title text-xl sm:text-2xl">Trabalho de Conclusão de Curso (TCC)</h1>

      {/* Instructions & Template */}
      <div className="grid gap-4 sm:gap-6 grid-cols-1 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Info className="w-5 h-5 text-primary" />
              Orientações
            </CardTitle>
          </CardHeader>
          <CardContent>
            {settings?.instructions ? (
              <div className="prose prose-sm max-w-none text-foreground whitespace-pre-wrap">
                {settings.instructions}
              </div>
            ) : (
              <p className="text-muted-foreground text-sm">Nenhuma orientação disponível ainda.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <FileText className="w-5 h-5 text-primary" />
              Modelo de TCC
            </CardTitle>
            <CardDescription>Baixe o modelo para formatar seu trabalho</CardDescription>
          </CardHeader>
          <CardContent>
            {settings?.template_path ? (
              <Button onClick={downloadTemplate} variant="outline" className="gap-2 max-w-full">
                <Download className="w-4 h-4 shrink-0" />
                <span className="truncate">{settings.template_name || "Baixar modelo"}</span>
              </Button>
            ) : (
              <p className="text-muted-foreground text-sm">Nenhum modelo disponível ainda.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Deadline info */}
      {settings && (acceptFrom || deadline) && (
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-col sm:flex-row flex-wrap gap-3 sm:gap-6 text-sm">
              {acceptFrom && (
                <div>
                  <span className="text-muted-foreground">Aceita a partir de: </span>
                  <span className="font-medium">{format(acceptFrom, "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}</span>
                </div>
              )}
              {deadline && (
                <div>
                  <span className="text-muted-foreground">Data limite: </span>
                  <span className="font-medium">{format(deadline, "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}</span>
                </div>
              )}
              <div>
                {isOpen && <Badge className="bg-green-600">Entregas abertas</Badge>}
                {isBeforeOpen && <Badge variant="secondary">Entregas ainda não começaram</Badge>}
                {isAfterDeadline && <Badge variant="destructive">Prazo encerrado</Badge>}
                {!acceptFrom && !deadline && <Badge variant="secondary">Datas não definidas</Badge>}
              </div>
            </div>
          </CardContent>
        </Card>
      )}


      {/* Submission area */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Upload className="w-5 h-5 text-primary" />
            Enviar TCC
          </CardTitle>
          <CardDescription>Envie seu trabalho em formato PDF (máx. 20MB)</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ErrorNotice message={errorNotice} onClose={() => setErrorNotice(null)} />

          {successNotice && (
            <div role="status" className="rounded-lg border-2 border-green-600/40 bg-green-600/10 p-4 space-y-1">
              <div className="flex items-start justify-between gap-3">
                <p className="flex items-center gap-2 font-semibold text-green-700 dark:text-green-500">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  {successNotice.replaced ? "TCC reenviado com sucesso!" : "TCC enviado com sucesso!"}
                </p>
                <button type="button" onClick={() => setSuccessNotice(null)} aria-label="Fechar aviso" className="text-muted-foreground hover:text-foreground text-sm">Fechar</button>
              </div>
              <p className="text-sm break-all">Arquivo: <span className="font-medium">{successNotice.fileName}</span></p>
              <p className="text-sm text-muted-foreground">
                Recebido em {format(successNotice.at, "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}. Status: <span className="font-medium">em análise</span>. Você não precisa enviar de novo.
              </p>
            </div>
          )}

          {submission && (
            <div className="p-4 rounded-lg border bg-muted/30 space-y-3">
              <p className="text-sm font-semibold flex items-center gap-2">
                {submission.status === "approved" ? <CheckCircle2 className="w-4 h-4 text-green-600" /> : <FileText className="w-4 h-4 text-muted-foreground" />}
                Seu TCC enviado
              </p>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
                  <span className="text-sm font-medium break-all">{submission.file_name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {statusBadge(submission.status)}
                  <Button size="sm" variant="ghost" onClick={downloadMyTcc} aria-label="Baixar meu TCC">
                    <Download className="w-4 h-4" />
                  </Button>
                  {canChange && (
                    <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setShowDeleteConfirm(true)} disabled={uploading || deleting} aria-label="Excluir meu envio">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  )}
                </div>
              </div>
              {timeline(submission.status)}
              <p className="text-xs text-muted-foreground">
                Enviado em {format(new Date(submission.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
              </p>
              {submission.feedback && (
                <div className="p-3 rounded-md bg-background border">
                  <p className="text-xs font-medium text-muted-foreground mb-1">Feedback do avaliador:</p>
                  <p className="text-sm">{submission.feedback}</p>
                </div>
              )}
            </div>
          )}

          {canChange && (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={handleFileChosen}
                disabled={uploading}
                className="hidden"
              />

              {!selectedFile ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="w-full rounded-lg border-2 border-dashed border-primary/50 bg-primary/5 hover:bg-primary/10 transition-colors px-4 py-8 flex flex-col items-center gap-2 text-center"
                >
                  <Upload className="w-8 h-8 text-primary" />
                  <span className="text-base font-semibold text-primary">
                    {submission ? "Escolher novo arquivo PDF" : "Escolher arquivo PDF"}
                  </span>
                  <span className="text-xs text-muted-foreground">Toque aqui para selecionar. O envio só acontece depois que você confirmar.</span>
                </button>
              ) : (
                <div className="rounded-lg border-2 border-primary/40 p-4 space-y-3">
                  <p className="text-sm font-semibold">Arquivo escolhido (ainda não enviado)</p>
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="w-5 h-5 text-primary shrink-0" />
                    <span className="text-sm font-medium break-all">{selectedFile.name}</span>
                    <span className="text-xs text-muted-foreground shrink-0">{formatSize(selectedFile.size)}</span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Button onClick={handleSend} disabled={uploading} size="lg" className="sm:flex-1">
                      {uploading ? (<><Loader2 className="w-4 h-4 mr-2 animate-spin" />Enviando... não feche esta tela</>) : (<><Upload className="w-4 h-4 mr-2" />Enviar TCC</>)}
                    </Button>
                    <Button variant="outline" size="lg" onClick={() => setSelectedFile(null)} disabled={uploading}>
                      Escolher outro
                    </Button>
                  </div>
                </div>
              )}

              {submission && (
                <p className="text-xs text-muted-foreground">
                  <AlertCircle className="w-3 h-3 inline mr-1" />
                  Enviar novamente substituirá o arquivo anterior e voltará o status para em análise.
                </p>
              )}
            </div>
          )}

          {!isOpen && !submission && (
            <p className="text-sm text-muted-foreground">
              {isBeforeOpen ? "As entregas ainda não estão abertas." : isAfterDeadline ? "O prazo de entrega já encerrou." : "Datas de entrega ainda não foram definidas."}
            </p>
          )}
          {submission && !canChange && (
            <p className="text-sm text-muted-foreground">
              {submission.status === "approved" ? "Seu TCC foi aprovado. Não é necessário fazer mais nada." : "O prazo de entrega encerrou; não é mais possível alterar o envio."}
            </p>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir o seu TCC enviado?</AlertDialogTitle>
            <AlertDialogDescription>
              O arquivo será removido e você ficará sem TCC entregue até enviar outro. Isso só é possível até a data limite ({deadline ? format(deadline, "dd/MM/yyyy 'às' HH:mm", { locale: ptBR }) : "—"}).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col gap-2">
            <AlertDialogAction onClick={(e) => { e.preventDefault(); void handleDelete(); }} disabled={deleting} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deleting ? "Excluindo..." : "Sim, excluir"}
            </AlertDialogAction>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
