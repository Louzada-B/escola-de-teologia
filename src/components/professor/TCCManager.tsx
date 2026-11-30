import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCohort } from "@/contexts/CohortContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/hooks/use-toast";
import { Download, CheckCircle, XCircle, Clock, Upload, Save, FileText, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import TCCReviewPanel from "./TCCReviewPanel";

interface TCCSettings {
  id?: string;
  accept_from: string;
  accept_from_time: string;
  deadline: string;
  deadline_time: string;
  template_path: string | null;
  template_name: string | null;
  instructions: string;
}

interface Submission {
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
  profiles?: { full_name: string | null; email: string };
  cohorts?: { name: string };
}

export default function TCCManager({ userId }: { userId: string }) {
  const { selectedCohort } = useCohort();
  const [settings, setSettings] = useState<TCCSettings>({ accept_from: "", accept_from_time: "00:00", deadline: "", deadline_time: "23:59", template_path: null, template_name: null, instructions: "" });
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [uploadingTemplate, setUploadingTemplate] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => { fetchAll(); }, [selectedCohort]);

  // silent=true recarrega os dados sem trocar a tela por "Carregando..." (mantém seleção e busca).
  const fetchAll = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const { data: s } = await supabase.from("tcc_settings").select("*").limit(1).maybeSingle();
      if (s) {
        setSettingsId(s.id);
        setSettings({
          accept_from: (s as any).accept_from ? (() => { const d = new Date((s as any).accept_from); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; })() : "",
          accept_from_time: (s as any).accept_from ? new Date((s as any).accept_from).toTimeString().slice(0, 5) : "00:00",
          deadline: (s as any).deadline ? (() => { const d = new Date((s as any).deadline); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; })() : "",
          deadline_time: (s as any).deadline ? new Date((s as any).deadline).toTimeString().slice(0, 5) : "23:59",
          template_path: (s as any).template_path,
          template_name: (s as any).template_name,
          instructions: (s as any).instructions || "",
        });
      }

      let query = supabase.from("tcc_submissions").select("*");
      if (selectedCohort) query = query.eq("cohort_id", selectedCohort.id);
      const { data: subs } = await query.order("created_at", { ascending: false });
      
      // Histórico de avaliações/reenvios (se a tabela ainda não existir, segue sem ele)
      const histUserIds = [...new Set((subs || []).map((s: any) => s.user_id))] as string[];
      let historyRows: any[] = [];
      if (histUserIds.length > 0) {
        const { data: hist, error: histError } = await (supabase.from("tcc_submission_history" as any) as any)
          .select("*")
          .in("user_id", histUserIds)
          .order("created_at", { ascending: true });
        if (!histError) historyRows = hist || [];
      }

      // Fetch profiles and cohorts separately
      const userIds = [...new Set([
        ...(subs || []).flatMap((s: any) => [s.user_id, s.reviewed_by]),
        ...historyRows.map((h: any) => h.actor_id),
      ].filter(Boolean))] as string[];
      const cohortIds = [...new Set((subs || []).map((s: any) => s.cohort_id))];
      
      const { data: profiles } = userIds.length > 0 
        ? await supabase.from("profiles").select("id, full_name, email").in("id", userIds)
        : { data: [] };
      const { data: cohorts } = cohortIds.length > 0
        ? await supabase.from("cohorts").select("id, name").in("id", cohortIds)
        : { data: [] };
      
      const profileMap = Object.fromEntries((profiles || []).map(p => [p.id, p]));
      const cohortMap = Object.fromEntries((cohorts || []).map(c => [c.id, c]));
      
      const enriched = (subs || []).map((s: any) => ({
        ...s,
        profiles: profileMap[s.user_id] || null,
        cohorts: cohortMap[s.cohort_id] || null,
        reviewer: s.reviewed_by ? profileMap[s.reviewed_by] || null : null,
        history: historyRows
          .filter((h: any) => h.user_id === s.user_id)
          .map((h: any) => ({ ...h, actor: h.actor_id ? profileMap[h.actor_id] || null : null })),
      }));
      
      setSubmissions(enriched);
      const fbMap: Record<string, string> = {};
      enriched.forEach((s: any) => { fbMap[s.id] = s.feedback || ""; });
      setFeedbackMap(fbMap);
    } finally {
      setLoading(false);
    }
  };

  const saveSettings = async () => {
    setSaving(true);
    try {
      const payload = {
        accept_from: settings.accept_from
          ? `${settings.accept_from}T${settings.accept_from_time || "00:00"}:00-03:00`
          : null,
        deadline: settings.deadline
          ? `${settings.deadline}T${settings.deadline_time || "23:59"}:00-03:00`
          : null,
        template_path: settings.template_path,
        template_name: settings.template_name,
        instructions: settings.instructions || null,
        updated_by: userId,
        updated_at: new Date().toISOString(),
      };

      if (settingsId) {
        const { error } = await supabase.from("tcc_settings").update(payload).eq("id", settingsId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("tcc_settings").insert(payload).select().single();
        if (error) throw error;
        setSettingsId(data.id);
      }
      toast({ title: "Configurações salvas!" });
    } catch (err: any) {
      toast({ title: "Erro ao salvar", description: err.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const handleTemplateUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingTemplate(true);
    try {
      const sanitized = file.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `tcc/templates/${crypto.randomUUID()}_${sanitized}`;
      if (settings.template_path) {
        await supabase.storage.from("course-files").remove([settings.template_path]);
      }
      const { error } = await supabase.storage.from("course-files").upload(path, file);
      if (error) throw error;
      setSettings(prev => ({ ...prev, template_path: path, template_name: file.name }));
      toast({ title: "Modelo enviado! Salve as configurações para aplicar." });
    } catch (err: any) {
      toast({ title: "Erro ao enviar modelo", description: err.message, variant: "destructive" });
    } finally {
      setUploadingTemplate(false);
    }
  };

  const downloadFile = (filePath: string) => {
    const { data } = supabase.storage.from("course-files").getPublicUrl(filePath);
    window.open(`${data.publicUrl}?download`, "_blank");
  };

  const statusBadge = (status: string) => {
    switch (status) {
      case "approved": return <Badge className="bg-green-600"><CheckCircle className="w-3 h-3 mr-1" />Aprovado</Badge>;
      case "rejected": return <Badge variant="destructive"><XCircle className="w-3 h-3 mr-1" />Reprovado</Badge>;
      default: return <Badge variant="secondary"><Clock className="w-3 h-3 mr-1" />Pendente</Badge>;
    }
  };

  if (loading) return <p className="text-muted-foreground">Carregando...</p>;

  return (
    <div className="space-y-6">
      {/* Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Configurações do TCC</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Aceitar a partir de</Label>
              <div className="flex gap-2">
                <Input type="date" value={settings.accept_from} onChange={e => setSettings(p => ({ ...p, accept_from: e.target.value }))} className="flex-1" />
                <Input type="time" value={settings.accept_from_time} onChange={e => setSettings(p => ({ ...p, accept_from_time: e.target.value }))} className="w-28" />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Data limite de entrega</Label>
              <div className="flex gap-2">
                <Input type="date" value={settings.deadline} onChange={e => setSettings(p => ({ ...p, deadline: e.target.value }))} className="flex-1" />
                <Input type="time" value={settings.deadline_time} onChange={e => setSettings(p => ({ ...p, deadline_time: e.target.value }))} className="w-28" />
              </div>
            </div>
          </div>

          <div>
            <Label>Orientações para os alunos</Label>
            <Textarea
              rows={5}
              value={settings.instructions}
              onChange={e => setSettings(p => ({ ...p, instructions: e.target.value }))}
              placeholder="Escreva aqui as orientações sobre o TCC..."
            />
          </div>

          <div>
            <Label>Modelo de TCC</Label>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 mt-1 min-w-0">
              <Input type="file" onChange={handleTemplateUpload} disabled={uploadingTemplate} className="max-w-full sm:max-w-sm" />
              {settings.template_name && (
                <span className="text-sm text-muted-foreground flex items-center gap-1 min-w-0">
                  <FileText className="w-3 h-3 shrink-0" />
                  <span className="truncate">{settings.template_name}</span>
                </span>
              )}
            </div>
          </div>

          <Button onClick={saveSettings} disabled={saving} className="gap-2">
            <Save className="w-4 h-4" />
            {saving ? "Salvando..." : "Salvar Configurações"}
          </Button>
        </CardContent>
      </Card>

      {/* Submissions */}
      <TCCReviewPanel
        submissions={submissions as any}
        userId={userId}
        cohortName={selectedCohort?.name}
        onChanged={() => fetchAll(true)}
      />
    </div>
  );
}
