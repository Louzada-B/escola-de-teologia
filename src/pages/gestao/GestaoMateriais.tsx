import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, Upload } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { supabase } from "@/integrations/supabase/client";
import PageHeader, { PageBody } from "@/components/layout/PageHeader";
import SidePanel from "@/components/layout/SidePanel";
import { embedUrl, hostLabel } from "@/lib/video";
import { fileExt, fileSizeLabel } from "@/lib/fileUrl";
import { cn } from "@/lib/utils";

/** Gestão · Materiais extras: o que não é de uma aula específica. Vale para todas as turmas. */

type Kind = "file" | "link" | "video";
type Material = {
  id: string;
  title: string;
  description: string | null;
  material_type: string;
  category: string;
  file_path: string | null;
  file_name: string | null;
  file_size: number | null;
  external_url: string | null;
  created_at: string;
  order_index: number | null;
};
type Form = { id: string | null; type: Kind; title: string; desc: string; cat: string; url: string; file: File | null; fileName: string | null };
type Bulk = { file: File; title: string; cat: string };

const CATS: [string, string][] = [
  ["leitura", "Leitura complementar"],
  ["video", "Vídeos"],
  ["referencia", "Referências"],
  ["ferramenta", "Ferramentas"],
  ["modelo", "Modelos e templates"],
  ["geral", "Geral"],
];
const CAT_LABEL = Object.fromEntries(CATS) as Record<string, string>;
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const NEW_MS = 7 * 86400000;
const dayMon = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")} ${MES[d.getMonth()]}`;
};
const baseName = (n: string) => n.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
const guessCat = (n: string) => (/\.(docx?|xlsx?|pptx?)$/i.test(n) && /modelo|template|fichamento/i.test(n) ? "modelo" : "leitura");

function storageName(fileName: string) {
  const i = fileName.lastIndexOf(".");
  const ext = i >= 0 ? fileName.slice(i).toLowerCase() : "";
  const base = (i >= 0 ? fileName.slice(0, i) : fileName)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  return `extra-materials/${base || "arquivo"}-${crypto.randomUUID()}${ext}`;
}

const field =
  "h-11 w-full rounded-lg border border-input bg-card px-3 text-[14.5px] text-foreground placeholder:text-ink-4 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15";
const labelCls = "flex flex-col gap-1.5 text-[13px] font-medium";

export default function GestaoMateriais() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const [items, setItems] = useState<Material[]>([]);
  const [loading, setLoading] = useState(true);
  const [cat, setCat] = useState("todos");
  const [form, setForm] = useState<Form | null>(null);
  const [err, setErr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [bulk, setBulk] = useState<Bulk[] | null>(null);
  const [drag, setDrag] = useState(false);
  const bulkInput = useRef<HTMLInputElement>(null);
  const oneInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("extra_materials")
      .select("id, title, description, material_type, category, file_path, file_name, file_size, external_url, created_at, order_index")
      .order("created_at", { ascending: false });
    setItems((data || []) as Material[]);
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const sections = useMemo(() => {
    const known = CATS.filter(([id]) => items.some((m) => m.category === id));
    const extra = [...new Set(items.map((m) => m.category))].filter((c) => !CAT_LABEL[c]).map((c) => [c, c] as [string, string]);
    return [...known, ...extra]
      .filter(([id]) => cat === "todos" || id === cat)
      .map(([id, label]) => ({ id, label, rows: items.filter((m) => m.category === id) }));
  }, [items, cat]);

  async function nextOrder() {
    return (items.reduce((a, m) => Math.max(a, m.order_index ?? 0), 0) || 0) + 1;
  }

  async function submit() {
    if (!form || !user) return;
    const needsFile = form.type === "file" && !form.file && !form.fileName;
    const needsUrl = form.type !== "file" && !/^https?:\/\//i.test(form.url.trim());
    if (!form.title.trim() || needsFile || needsUrl) {
      setErr(true);
      return;
    }
    setBusy(true);
    try {
      const old = form.id ? items.find((m) => m.id === form.id) : undefined;
      let fileCols: Pick<Material, "file_path" | "file_name" | "file_size"> & { file_type: string | null } = {
        file_path: old?.file_path ?? null,
        file_name: old?.file_name ?? null,
        file_size: old?.file_size ?? null,
        file_type: null,
      };
      if (form.type === "file" && form.file) {
        const path = storageName(form.file.name);
        const { error } = await supabase.storage.from("course-files").upload(path, form.file);
        if (error) throw error;
        fileCols = { file_path: path, file_name: form.file.name, file_size: form.file.size, file_type: form.file.type };
      }
      if (form.type !== "file") fileCols = { file_path: null, file_name: null, file_size: null, file_type: null };
      const row = {
        title: form.title.trim(),
        description: form.desc.trim() || null,
        material_type: form.type,
        category: form.cat,
        external_url: form.type !== "file" ? form.url.trim() : null,
        file_path: fileCols.file_path,
        file_name: fileCols.file_name,
        file_size: fileCols.file_size,
        ...(fileCols.file_type ? { file_type: fileCols.file_type } : {}),
      };
      const { error } = form.id
        ? await supabase.from("extra_materials").update(row).eq("id", form.id)
        : await supabase.from("extra_materials").insert({ ...row, created_by: user.id, order_index: await nextOrder() });
      if (error) throw error;
      // Arquivo trocado ou virou link: o antigo sai do armazenamento.
      if (old?.file_path && old.file_path !== fileCols.file_path) await supabase.storage.from("course-files").remove([old.file_path]);
      toast.success(form.id ? "Material salvo" : "Material publicado", { description: form.id ? undefined : "Os alunos já veem na aba Materiais extras." });
      setForm(null);
      await load();
    } catch (e) {
      toast.error("Não foi possível salvar", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!form?.id) return;
    const m = items.find((x) => x.id === form.id);
    const { error } = await supabase.from("extra_materials").delete().eq("id", form.id);
    if (error) return toast.error("Não foi possível excluir", { description: error.message });
    if (m?.file_path) await supabase.storage.from("course-files").remove([m.file_path]);
    toast.success("Material excluído");
    setForm(null);
    await load();
  }

  async function publishBulk() {
    if (!bulk || !user) return;
    setBusy(true);
    let ok = 0;
    let order = await nextOrder();
    for (const b of bulk) {
      if (!b.title.trim()) continue;
      const path = storageName(b.file.name);
      const { error: upErr } = await supabase.storage.from("course-files").upload(path, b.file);
      if (upErr) {
        toast.error(`Não foi possível enviar "${b.file.name}"`, { description: upErr.message });
        continue;
      }
      const { error } = await supabase.from("extra_materials").insert({
        title: b.title.trim(),
        description: null,
        material_type: "file",
        category: b.cat,
        file_path: path,
        file_name: b.file.name,
        file_size: b.file.size,
        file_type: b.file.type,
        external_url: null,
        created_by: user.id,
        order_index: order++,
      });
      if (error) {
        await supabase.storage.from("course-files").remove([path]);
        toast.error(`"${b.file.name}" não foi registrado`, { description: error.message });
        continue;
      }
      ok++;
    }
    setBusy(false);
    setBulk(null);
    await load();
    if (ok) toast.success(`${ok} ${ok === 1 ? "material publicado" : "materiais publicados"}`);
  }

  function takeFiles(list: FileList | null) {
    const arr = Array.from(list || []).filter((f) => f.size <= 50 * 1024 * 1024);
    if (!arr.length) return;
    if (arr.length === 1) {
      const f = arr[0];
      setForm({ id: null, type: "file", title: baseName(f.name), desc: "", cat: cat === "todos" ? guessCat(f.name) : cat, url: "", file: f, fileName: null });
      return;
    }
    setBulk(arr.map((f) => ({ file: f, title: baseName(f.name), cat: cat === "todos" ? guessCat(f.name) : cat })));
  }

  const yt = form?.type === "video" && !!embedUrl(form.url);

  return (
    <PageBody>
      <PageHeader
        eyebrow={`${items.length} ${items.length === 1 ? "material" : "materiais"} · o que não é de uma aula específica`}
        title="Materiais extras"
        actions={
          <button
            type="button"
            onClick={() => {
              setErr(false);
              setConfirmDel(false);
              setForm({ id: null, type: "file", title: "", desc: "", cat: cat === "todos" ? "leitura" : cat, url: "", file: null, fileName: null });
            }}
            className="flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-[13.5px] font-medium text-primary-foreground hover:bg-[#172440]"
          >
            <Plus className="h-4 w-4" />
            Novo material
          </button>
        }
      />

      {selectedCohort && !selectedCohort.is_active && (
        <div role="note" className="rounded-[10px] border border-gold-line bg-gold-tint px-4 py-3 text-[13.5px] leading-normal text-ink-2">
          A {selectedCohort.name} está encerrada e os alunos dela só veem a tela de conclusão. Os materiais extras valem para todas as turmas: o que você publicar aqui aparece para a turma em andamento.
        </div>
      )}

      {bulk ? (
        <section className="flex flex-col gap-3.5 rounded-xl border border-border bg-card px-5 py-5 sm:px-6">
          <div className="flex flex-col gap-1">
            <span className="text-[17px] font-semibold">
              {bulk.length} arquivos prontos para publicar
            </span>
            <span className="text-[13px] text-muted-foreground">Confira o título e a categoria de cada um.</span>
          </div>
          {bulk.map((b, i) => (
            <div key={i} className="grid grid-cols-1 items-center gap-2 border-t border-line-soft pt-3 sm:grid-cols-[44px_minmax(0,1fr)_200px_70px] sm:gap-3">
              <span className="hidden font-mono text-[10.5px] text-gold-ink sm:block">{fileExt(b.file.name)}</span>
              <input value={b.title} onChange={(e) => setBulk(bulk.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} aria-label="Título" className={cn(field, "h-10")} />
              <select value={b.cat} onChange={(e) => setBulk(bulk.map((x, j) => (j === i ? { ...x, cat: e.target.value } : x)))} aria-label="Categoria" className={cn(field, "h-10")}>
                {CATS.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
              <span className="font-mono text-[11px] text-muted-foreground sm:text-right">{fileSizeLabel(b.file.size)}</span>
            </div>
          ))}
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={() => void publishBulk()} disabled={busy} className="flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-[13.5px] font-medium text-primary-foreground hover:bg-[#172440] disabled:opacity-70">
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Publicar {bulk.length}
            </button>
            <button type="button" onClick={() => setBulk(null)} className="h-10 rounded-lg border border-input bg-card px-4 text-[13.5px] text-ink-2 hover:bg-secondary">
              Cancelar
            </button>
          </div>
        </section>
      ) : (
        <button
          type="button"
          onClick={() => bulkInput.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            takeFiles(e.dataTransfer.files);
          }}
          className={cn(
            "flex min-h-[64px] items-center justify-center gap-2.5 rounded-xl border-[1.5px] border-dashed px-4 py-3 text-sm text-ink-2 transition-colors",
            drag ? "border-primary bg-[#E6EAF2]" : "border-[#C9C3B5] bg-[#FBFAF7] hover:bg-secondary",
          )}
        >
          <Upload className="h-4 w-4 shrink-0" />
          Arraste um ou vários arquivos aqui para publicar
          <span className="hidden text-muted-foreground sm:inline">· ou clique para escolher</span>
        </button>
      )}
      <input ref={bulkInput} type="file" multiple className="hidden" onChange={(e) => (takeFiles(e.target.files), (e.target.value = ""))} />

      <div role="tablist" aria-label="Categoria" className="-mx-5 flex gap-2 overflow-x-auto px-5 sm:mx-0 sm:flex-wrap sm:px-0">
        {[["todos", "Todos"] as [string, string], ...CATS].map(([id, label]) => {
          const n = id === "todos" ? items.length : items.filter((m) => m.category === id).length;
          if (id !== "todos" && !n) return null;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={cat === id}
              onClick={() => setCat(id)}
              className={cn(
                "flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-[13px] transition-colors",
                cat === id ? "border-primary bg-primary text-white" : "border-input bg-card text-ink-2 hover:bg-secondary",
              )}
            >
              {label}
              <span className={cn("font-mono text-[11px]", cat === id ? "text-white/70" : "text-muted-foreground")}>{n}</span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex justify-center py-16 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <p className="m-0 rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">Nenhum material ainda. Arraste arquivos acima ou use “Novo material”.</p>
      ) : (
        <div className="flex flex-col gap-7">
          {sections.map((s) => (
            <section key={s.id} className="flex flex-col gap-2.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">
                {s.label} · {s.rows.length}
              </span>
              <div className="rounded-xl border border-border bg-card">
                {s.rows.map((m, i) => {
                  const isNew = Date.now() - new Date(m.created_at).getTime() < NEW_MS;
                  const ext = m.material_type === "file" ? fileExt(m.file_name || "") : m.material_type === "video" ? "VÍDEO" : "LINK";
                  const meta = m.material_type === "file" ? fileSizeLabel(m.file_size) : m.external_url ? hostLabel(m.external_url) : "";
                  return (
                    <div key={m.id} className={cn("grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3.5 sm:grid-cols-[52px_minmax(0,1fr)_110px_64px_auto] sm:px-5", i > 0 && "border-t border-line-soft")}>
                      <span className="font-mono text-[10.5px] text-gold-ink">{ext}</span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex items-start gap-2 text-[14.5px] font-medium sm:items-center">
                          <span className="min-w-0 sm:truncate">{m.title}</span>
                          {isNew && <span className="shrink-0 rounded-full bg-gold-tint px-2 py-0.5 font-mono text-[10px] text-gold-ink">novo</span>}
                        </span>
                        {m.description && <span className="line-clamp-2 text-[13px] text-muted-foreground">{m.description}</span>}
                      </span>
                      <span className="hidden truncate font-mono text-[11px] text-muted-foreground sm:block">{meta}</span>
                      <span className="hidden font-mono text-[11px] text-muted-foreground sm:block">{dayMon(m.created_at)}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setErr(false);
                          setConfirmDel(false);
                          setForm({
                            id: m.id,
                            type: (m.material_type as Kind) || "file",
                            title: m.title,
                            desc: m.description || "",
                            cat: m.category,
                            url: m.external_url || "",
                            file: null,
                            fileName: m.file_name,
                          });
                        }}
                        className="h-9 rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2 hover:bg-secondary"
                      >
                        Editar
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <SidePanel
        open={!!form}
        onOpenChange={(o) => !o && setForm(null)}
        width={520}
        label={form?.id ? "Editar material" : "Novo material"}
        footer={
          form && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={() => void submit()} disabled={busy} className="flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-[13.5px] font-medium text-primary-foreground hover:bg-[#172440] disabled:opacity-70">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                {form.id ? "Salvar" : "Publicar"}
              </button>
              {form.id &&
                (confirmDel ? (
                  <span className="flex items-center gap-2 text-[13px]">
                    Excluir?
                    <button type="button" onClick={() => void remove()} className="h-9 rounded-lg bg-destructive px-3 text-[13px] font-medium text-white">
                      Excluir
                    </button>
                    <button type="button" onClick={() => setConfirmDel(false)} className="h-9 rounded-lg border border-input bg-card px-3 text-[13px] text-ink-2">
                      Cancelar
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setConfirmDel(true)} className="flex items-center gap-1.5 text-[13px] text-destructive hover:underline">
                    <Trash2 className="h-3.5 w-3.5" />
                    Excluir
                  </button>
                ))}
            </div>
          )
        }
      >
        {form && (
          <div className="flex flex-col gap-4 px-5 pb-6 sm:px-8">
            <div role="group" aria-label="Tipo" className="flex self-start rounded-[10px] border border-input p-[3px]">
              {(
                [
                  ["file", "Arquivo"],
                  ["link", "Link"],
                  ["video", "Vídeo"],
                ] as [Kind, string][]
              ).map(([t, label]) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={form.type === t}
                  onClick={() => setForm({ ...form, type: t, cat: t === "video" && form.cat === "leitura" ? "video" : form.cat })}
                  className={cn("h-[34px] rounded-[7px] px-3.5 text-[13px] font-medium", form.type === t ? "bg-primary text-white" : "text-ink-2 hover:bg-secondary")}
                >
                  {label}
                </button>
              ))}
            </div>
            {form.type === "file" ? (
              form.file || form.fileName ? (
                <div className="flex items-center justify-between gap-3 rounded-[10px] border border-border px-3.5 py-3">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span className="font-mono text-[10.5px] text-gold-ink">{fileExt(form.file?.name || form.fileName || "")}</span>
                    <span className="truncate text-[13.5px] font-medium">{form.file?.name || form.fileName}</span>
                  </span>
                  <button type="button" onClick={() => oneInput.current?.click()} className="shrink-0 text-[13px] font-medium text-primary hover:underline">
                    Trocar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => oneInput.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = e.dataTransfer.files?.[0];
                    if (f) setForm({ ...form, file: f, title: form.title || baseName(f.name) });
                  }}
                  className={cn("flex h-24 items-center justify-center rounded-[10px] border-[1.5px] border-dashed bg-[#FBFAF7] px-4 text-sm text-ink-2 hover:bg-secondary", err ? "border-destructive" : "border-[#C9C3B5]")}
                >
                  Arraste o arquivo aqui ou&nbsp;<span className="font-medium text-primary underline">escolha no computador</span>
                </button>
              )
            ) : (
              <label className={labelCls}>
                {form.type === "video" ? "Link do vídeo" : "Endereço do site"}
                <input value={form.url} onChange={(e) => (setForm({ ...form, url: e.target.value }), setErr(false))} placeholder="https://" className={cn(field, err && !/^https?:\/\//i.test(form.url.trim()) && "border-destructive")} />
              </label>
            )}
            {yt && <span className="-mt-2 text-[12.5px] text-primary">Vídeo reconhecido. O aluno assiste dentro do portal.</span>}
            {form.type === "video" && form.url.trim() && !yt && <span className="-mt-2 text-[12.5px] text-muted-foreground">Esse endereço não é do YouTube nem do Vimeo; o aluno abre num link.</span>}
            <input
              ref={oneInput}
              type="file"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) setForm({ ...form, file: f, title: form.title || baseName(f.name) });
                e.target.value = "";
              }}
            />
            <label className={labelCls}>
              Título
              <input value={form.title} onChange={(e) => (setForm({ ...form, title: e.target.value }), setErr(false))} className={cn(field, err && !form.title.trim() && "border-destructive")} />
            </label>
            <label className={labelCls}>
              <span>
                Descrição <span className="font-normal text-muted-foreground">(uma frase dizendo por que vale a pena)</span>
              </span>
              <textarea rows={3} value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} className={cn(field, "h-auto resize-y py-2.5 leading-normal")} />
            </label>
            <label className={labelCls}>
              Categoria
              <select value={form.cat} onChange={(e) => setForm({ ...form, cat: e.target.value })} className={field}>
                {CATS.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
                {!CAT_LABEL[form.cat] && <option value={form.cat}>{form.cat}</option>}
              </select>
            </label>
            {err && (
              <span role="alert" className="text-[13px] text-destructive">
                Falta o título ou o {form.type === "file" ? "arquivo" : "link (começando com https://)"}.
              </span>
            )}
          </div>
        )}
      </SidePanel>
    </PageBody>
  );
}
