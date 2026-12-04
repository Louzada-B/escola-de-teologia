import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAll } from '@/lib/fetchAll';
import { useCohort } from "@/contexts/CohortContext";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/hooks/use-toast";
import { Download, Award, CheckCircle, XCircle, Eye, Send } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CertificatePreview, generateCertificatePdf, todayBR } from "@/components/certificate/Certificate";

interface StudentEligibility {
  userId: string;
  fullName: string;
  email: string;
  attendanceRegular: number;
  attendanceSpecial: number;
  quizCompletion: number;
  readingCompletion: number;
  tccApproved: boolean;
  eligible: boolean;
}

// ─── Main component ──────────────────────────────────────────────────────────

export default function CertificatesManager() {
  const { selectedCohort } = useCohort();
  const { user } = useAuth();
  const [students, setStudents]       = useState<StudentEligibility[]>([]);
  const [loading, setLoading]         = useState(false);
  const [processing, setProcessing]   = useState(false);
  const [previewStudent, setPreviewStudent] = useState<StudentEligibility | null>(null);
  const [issuedMap, setIssuedMap]     = useState<Record<string, boolean>>({});
  const [emailSentMap, setEmailSentMap] = useState<Record<string, boolean>>({});
  const [progress, setProgress]       = useState("");
  const [courseEndDate, setCourseEndDate] = useState<string | null>(null);

  useEffect(() => {
    if (selectedCohort) { fetchEligibility(); fetchIssued(); }
  }, [selectedCohort]);

  async function fetchIssued() {
    if (!selectedCohort) return;
    const { data } = await supabase
      .from("issued_certificates")
      .select("user_id, email_sent")
      .eq("cohort_id", selectedCohort.id);
    const issued: Record<string, boolean> = {};
    const emails: Record<string, boolean> = {};
    (data || []).forEach((r: any) => {
      issued[r.user_id] = true;
      emails[r.user_id] = r.email_sent ?? false;
    });
    setIssuedMap(issued);
    setEmailSentMap(emails);
  }

  async function fetchEligibility() {
    if (!selectedCohort) return;
    setLoading(true);

    const { data: cs } = await supabase
      .from("cohort_students").select("user_id").eq("cohort_id", selectedCohort.id);
    const ids = (cs || []).map((r: any) => r.user_id);
    if (!ids.length) { setStudents([]); setLoading(false); return; }

    const { data: profiles } = await supabase
      .from("profiles").select("id, full_name, email").in("id", ids);
    const pMap: Record<string, any> = {};
    (profiles || []).forEach((p: any) => { pMap[p.id] = p; });

    const { data: lessons } = await supabase
      .from("lessons")
      .select("id, event_type, mandatory_attendance")
      .gte("scheduled_date", selectedCohort.start_date)
      .lte("scheduled_date", selectedCohort.end_date)
      .eq("mandatory_attendance", true);

    const regular  = (lessons || []).filter((l: any) => l.event_type === "aula");
    const special  = (lessons || []).filter((l: any) => l.event_type === "aula_especial");
    const allIds   = (lessons || []).map((l: any) => l.id);

    const { data: attendance } = await fetchAll(() => supabase
      .from("attendance_records").select("user_id, lesson_id")
      .in("user_id", ids)
      .in("lesson_id", allIds.length ? allIds : ["none"])
      .order("id"));

    const now = new Date().toISOString();

    // Última data cadastrada de cada categoria (independente de ter ocorrido ou não)
    const lastRegularDate = regular.length > 0
      ? regular.map((l: any) => l.scheduled_date).filter(Boolean).sort().pop() ?? null
      : null;
    const lastSpecialDate = special.length > 0
      ? special.map((l: any) => l.scheduled_date).filter(Boolean).sort().pop() ?? null
      : null;

    const { data: quizzes }   = await supabase
      .from("quizzes")
      .select("id, available_from, available_until, counts_for_completion")
      .gte("available_from", "1900-01-01"); // busca todos

    // Leituras obrigatórias: aulas com required_reading definido, cujo prazo
    // (início da própria aula) já passou -- mesmo raciocínio de "só conta o
    // que já venceu" usado pros outros critérios.
    const { data: readingLessons } = await supabase
      .from("lessons")
      .select("id, scheduled_date, start_time, required_reading")
      .gte("scheduled_date", selectedCohort.start_date)
      .lte("scheduled_date", selectedCohort.end_date)
      .not("required_reading", "is", null);
    const pastReadingLessons = (readingLessons || []).filter((l: any) => {
      if (!l.scheduled_date) return false;
      const dt = new Date(`${l.scheduled_date}T${l.start_time || "23:59"}`);
      return dt <= new Date(now);
    });
    const totalReadings = pastReadingLessons.length;
    const readingLessonIds = pastReadingLessons.map((l: any) => l.id);
    const { data: readingConfs } = await fetchAll(() => supabase
      .from("reading_confirmations")
      .select("user_id, lesson_id")
      .in("user_id", ids)
      .in("lesson_id", readingLessonIds.length ? readingLessonIds : ["none"])
      .order("id"));

    // Último available_until entre os questionários da turma
    const cohortQuizIds = new Set((quizzes || []).map((q: any) => q.id));
    const lastQuizDate = (quizzes || [])
      .filter((q: any) => q.available_until)
      .map((q: any) => q.available_until)
      .sort().pop() ?? null;

    // Curso completo quando hoje passou das três últimas datas cadastradas
    const today = now.slice(0, 10);
    const courseComplete =
      (!lastRegularDate || today >= lastRegularDate) &&
      (!lastSpecialDate || today >= lastSpecialDate) &&
      (!lastQuizDate    || today >= lastQuizDate.slice(0, 10));

    // Data mais tardia para exibir ao professor
    const latestDate = [lastRegularDate, lastSpecialDate, lastQuizDate?.slice(0, 10)]
      .filter(Boolean).sort().pop() ?? null;
    setCourseEndDate(latestDate);
    // Denominador: só quizzes já VENCIDOS (available_until já passou) E que
    // contam pra conclusão -- mesma lógica do painel e das análises. Sem
    // available_until, o quiz nunca "vence" sozinho e não entra na conta.
    const openedQuizzes = (quizzes || []).filter(
      (q: any) => q.available_until && q.available_until < now && q.counts_for_completion !== false
    );
    const totalQuiz = openedQuizzes.length;
    const openedQuizIds = new Set(openedQuizzes.map((q: any) => q.id));
    const { data: responses } = await fetchAll(() => supabase
      .from("quiz_responses").select("user_id, quiz_id").in("user_id", ids).order("id"));

    // TCC aprovados por aluno
    const { data: tccSubs } = await supabase
      .from("tcc_submissions")
      .select("user_id, status")
      .in("user_id", ids)
      .eq("cohort_id", selectedCohort.id)
      .eq("status", "approved");
    const approvedTccIds = new Set((tccSubs || []).map((t: any) => t.user_id));

    // Só aulas já realizadas como denominador (igual ao dashboard)
    const todayStr = now.slice(0, 10);
    const pastRegular = regular.filter((l: any) => l.scheduled_date && l.scheduled_date <= todayStr);
    const pastSpecial = special.filter((l: any) => l.scheduled_date && l.scheduled_date <= todayStr);

    const result: StudentEligibility[] = ids.map((uid: string) => {
      const p = pMap[uid] || {};
      const att = (attendance || []).filter((a: any) => a.user_id === uid);

      const regDone = att.filter((a: any) => pastRegular.some((l: any) => l.id === a.lesson_id)).length;
      const speDone = att.filter((a: any) => pastSpecial.some((l: any) => l.id === a.lesson_id)).length;
      const attReg  = pastRegular.length > 0 ? (regDone / pastRegular.length) * 100 : 100;
      const attSpe  = pastSpecial.length > 0 ? (speDone / pastSpecial.length) * 100 : 100;
      const quizSet = new Set(
        (responses || [])
          .filter((r: any) => r.user_id === uid && openedQuizIds.has(r.quiz_id))
          .map((r: any) => r.quiz_id)
      );
      const quizPct = totalQuiz > 0 ? (quizSet.size / totalQuiz) * 100 : 100;
      const readingSet = new Set(
        (readingConfs || []).filter((r: any) => r.user_id === uid).map((r: any) => r.lesson_id)
      );
      const readingPct = totalReadings > 0 ? (readingSet.size / totalReadings) * 100 : 100;
      const tccApproved = approvedTccIds.has(uid);
      const eligible = courseComplete && attReg >= 75 && attSpe >= 20 && quizPct >= 75 && readingPct >= 75 && tccApproved;

      return {
        userId: uid,
        fullName: p.full_name || "Sem nome",
        email:    p.email     || "",
        attendanceRegular: Math.round(attReg),
        attendanceSpecial: Math.round(attSpe),
        quizCompletion:    Math.round(quizPct),
        readingCompletion: Math.round(readingPct),
        tccApproved,
        eligible,
      };
    });

    result.sort((a, b) => (a.eligible === b.eligible ? a.fullName.localeCompare(b.fullName) : a.eligible ? -1 : 1));
    setStudents(result);
    setLoading(false);
  }

  async function downloadSingle(student: StudentEligibility) {
    if (!selectedCohort) return;
    const doc = await generateCertificatePdf(student, selectedCohort);
    doc.save(`Certificado_${student.fullName.replace(/\s+/g, "_")}.pdf`);
  }

  async function handleIssueAll() {
    if (!selectedCohort || !user) return;

    const pending = students.filter(s => s.eligible && !issuedMap[s.userId]);
    if (!pending.length) {
      toast({ title: "Nenhum aluno pendente", description: "Todos os alunos aptos já foram contemplados." });
      return;
    }

    setProcessing(true);
    let successCount = 0;
    let errorCount   = 0;

    for (let i = 0; i < pending.length; i++) {
      const s = pending[i];
      setProgress(`Processando ${i + 1}/${pending.length}: ${s.fullName}…`);

      try {
        // Generate PDF
        const doc     = await generateCertificatePdf(s, selectedCohort);
        const pdfB64  = doc.output("datauristring").split(",")[1];

        // Send email
        const { error: fnError } = await supabase.functions.invoke("send-certificate", {
          body: {
            studentEmail: s.email,
            studentName:  s.fullName,
            cohortName:   selectedCohort.name,
            issuedDate:   todayBR(),
            pdfBase64:    pdfB64,
          },
        });

        const emailOk = !fnError;

        // Record in DB
        await supabase.from("issued_certificates").insert({
          user_id:    s.userId,
          cohort_id:  selectedCohort.id,
          template_id: null,
          issued_by:  user.id,
          email_sent: emailOk,
        } as any);

        if (emailOk) successCount++;
        else { errorCount++; console.warn("Email error for", s.email, fnError); }
      } catch (err: any) {
        errorCount++;
        console.error("Certificate error for", s.fullName, err);
      }
    }

    setProgress("");
    setProcessing(false);
    fetchIssued();

    toast({
      title: `${successCount} certificado(s) enviado(s)!`,
      description: errorCount > 0 ? `${errorCount} envio(s) falharam — verifique os secrets SMTP.` : undefined,
    });
  }

  async function handleResendEmail(student: StudentEligibility) {
    if (!selectedCohort) return;
    setProcessing(true);
    try {
      const doc    = await generateCertificatePdf(student, selectedCohort);
      const pdfB64 = doc.output("datauristring").split(",")[1];

      const { error } = await supabase.functions.invoke("send-certificate", {
        body: {
          studentEmail: student.email,
          studentName:  student.fullName,
          cohortName:   selectedCohort.name,
          issuedDate:   todayBR(),
          pdfBase64:    pdfB64,
        },
      });

      if (error) throw error;

      await supabase.from("issued_certificates")
        .update({ email_sent: true } as any)
        .eq("user_id", student.userId)
        .eq("cohort_id", selectedCohort.id);

      toast({ title: "E-mail reenviado com sucesso!" });
      fetchIssued();
    } catch (err: any) {
      toast({ title: "Erro ao reenviar", description: err.message, variant: "destructive" });
    } finally {
      setProcessing(false);
    }
  }

  function downloadCSV() {
    const eligible = students.filter(s => s.eligible);
    if (!eligible.length) return;
    const rows = eligible.map(s =>
      `"${s.fullName}","${s.email}",${s.attendanceRegular},${s.attendanceSpecial},${s.quizCompletion},${s.readingCompletion}`
    );
    const csv  = ["Nome,Email,Presença Aulas (%),Presença Especiais (%),Questionários (%),Leituras (%)", ...rows].join("\n");
    const url  = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a    = document.createElement("a");
    a.href     = url;
    a.download = `alunos-aptos-${selectedCohort?.name || "turma"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const eligible  = students.filter(s => s.eligible);
  const pending   = eligible.filter(s => !issuedMap[s.userId]);

  if (!selectedCohort) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-muted-foreground">
          Selecione uma turma para gerenciar certificados.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">

      {/* Summary card */}
      <Card className="card-academic">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 font-heading text-lg">
            <Award className="w-5 h-5" />
            Certificados — {selectedCohort.name}
          </CardTitle>
          <div className="flex flex-wrap gap-2 pt-1">
            <Badge variant="secondary">{students.length} alunos</Badge>
            <Badge className="bg-green-500/10 text-green-700 border-green-200">{eligible.length} aptos</Badge>
            <Badge className="bg-amber-500/10 text-amber-700 border-amber-200">{pending.length} pendentes</Badge>
            <Badge className="bg-blue-500/10 text-blue-700 border-blue-200">
              {eligible.length - pending.length} emitidos
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            <Button
              onClick={handleIssueAll}
              disabled={processing || pending.length === 0 || !courseEndDate || new Date().toISOString().slice(0,10) < courseEndDate}
              className="gap-2"
            >
              <Send className="w-4 h-4" />
              {processing ? (progress || "Processando…") : `Emitir e Enviar (${pending.length})`}
            </Button>
            {courseEndDate && new Date().toISOString().slice(0,10) < courseEndDate && (
              <p className="text-xs text-muted-foreground mt-2">
                Emissão disponível após {new Date(courseEndDate + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" })}.
              </p>
            )}
            {eligible.length > 0 && (
              <Button variant="outline" onClick={downloadCSV} className="gap-2">
                <Download className="w-4 h-4" /> Exportar CSV
              </Button>
            )}
          </div>
          {processing && progress && (
            <p className="text-xs text-muted-foreground mt-3 animate-pulse">{progress}</p>
          )}
        </CardContent>
      </Card>

      {/* Students table */}
      <Card className="card-academic">
        <CardHeader>
          <CardTitle className="font-heading text-base">Elegibilidade por Aluno</CardTitle>
          <p className="text-xs text-muted-foreground">
            Critérios: ≥ 75% presença em aulas · ≥ 20% presença em aulas especiais · ≥ 75% questionários
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <p className="text-center text-muted-foreground py-8">Carregando…</p>
          ) : students.length === 0 ? (
            <p className="text-center text-muted-foreground py-8">Nenhum aluno encontrado nesta turma.</p>
          ) : (
            <div className="overflow-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/50">
                  <tr>
                    <th className="text-left p-3 font-medium">Aluno</th>
                    <th className="text-center p-3 font-medium">Aulas</th>
                    <th className="text-center p-3 font-medium">Especiais</th>
                    <th className="text-center p-3 font-medium">Quiz</th>
                    <th className="text-center p-3 font-medium">Leitura</th>
                    <th className="text-center p-3 font-medium">TCC</th>
                    <th className="text-center p-3 font-medium">Status</th>
                    <th className="text-center p-3 font-medium">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map(s => (
                    <tr key={s.userId} className="border-t hover:bg-muted/30 transition-colors">
                      <td className="p-3">
                        <p className="font-medium font-body">{s.fullName}</p>
                        <p className="text-xs text-muted-foreground">{s.email}</p>
                      </td>
                      <td className="text-center p-3">
                        <Badge variant={s.attendanceRegular >= 75 ? "default" : "destructive"}>
                          {s.attendanceRegular}%
                        </Badge>
                      </td>
                      <td className="text-center p-3">
                        <Badge variant={s.attendanceSpecial >= 20 ? "default" : "destructive"}>
                          {s.attendanceSpecial}%
                        </Badge>
                      </td>
                      <td className="text-center p-3">
                        <Badge variant={s.quizCompletion >= 75 ? "default" : "destructive"}>
                          {s.quizCompletion}%
                        </Badge>
                      </td>
                      <td className="text-center p-3">
                        <Badge variant={s.readingCompletion >= 75 ? "default" : "destructive"}>
                          {s.readingCompletion}%
                        </Badge>
                      </td>
                      <td className="text-center p-3">
                        <Badge variant={s.tccApproved ? "default" : "destructive"}>
                          {s.tccApproved ? "Aprovado" : "Pendente"}
                        </Badge>
                      </td>
                      <td className="text-center p-3">
                        {!courseEndDate || new Date().toISOString().slice(0,10) < courseEndDate ? (
                          <div className="flex items-center justify-center gap-1 text-muted-foreground">
                            <span className="text-xs">Em andamento</span>
                          </div>
                        ) : s.eligible ? (
                          <div className="flex flex-col items-center gap-0.5">
                            <div className="flex items-center gap-1 text-green-600">
                              <CheckCircle className="w-4 h-4" />
                              <span className="text-xs">
                                {issuedMap[s.userId]
                                  ? emailSentMap[s.userId] ? "Enviado" : "Emitido"
                                  : "Apto"}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-center gap-1 text-red-500">
                            <XCircle className="w-4 h-4" />
                            <span className="text-xs">Não apto</span>
                          </div>
                        )}
                      </td>
                      <td className="text-center p-3">
                        <div className="flex items-center justify-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Pré-visualizar"
                            onClick={() => setPreviewStudent(s)}
                          >
                            <Eye className="w-4 h-4 text-muted-foreground" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            title="Baixar PDF"
                            onClick={() => downloadSingle(s)}
                          >
                            <Download className="w-4 h-4 text-muted-foreground" />
                          </Button>
                          {issuedMap[s.userId] && !emailSentMap[s.userId] && (
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Reenviar e-mail"
                              onClick={() => handleResendEmail(s)}
                              disabled={processing}
                            >
                              <Send className="w-4 h-4 text-amber-500" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Preview dialog */}
      <Dialog open={!!previewStudent} onOpenChange={open => !open && setPreviewStudent(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle className="font-heading">
              Pré-visualização — {previewStudent?.fullName}
            </DialogTitle>
          </DialogHeader>
          {previewStudent && selectedCohort && (
            <div className="space-y-4">
              <CertificatePreview student={previewStudent} cohort={selectedCohort} />
              <div className="flex gap-2 justify-end">
                <Button variant="outline" onClick={() => setPreviewStudent(null)}>Fechar</Button>
                <Button onClick={() => { downloadSingle(previewStudent); setPreviewStudent(null); }} className="gap-2">
                  <Download className="w-4 h-4" /> Baixar PDF
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
