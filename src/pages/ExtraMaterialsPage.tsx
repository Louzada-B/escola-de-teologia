import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Download, ExternalLink, Search, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageBody } from "@/components/layout/PageHeader";
import SidePanel from "@/components/layout/SidePanel";
import VideoBlock from "@/components/VideoEmbed";
import { fileDownloadUrl, fileExt, fileSizeLabel } from "@/lib/fileUrl";
import { embedUrl, hostLabel } from "@/lib/video";
import { cn } from "@/lib/utils";

/**
 * Materiais extras: valem para todas as turmas (não há filtro por turma).
 * "Novo" = publicado nos últimos 7 dias.
 */

type Material = {
  id: string;
  title: string;
  description: string | null;
  material_type: string; // file | link | video
  file_path: string | null;
  file_name: string | null;
  file_size: number | null;
  external_url: string | null;
  category: string;
  created_at: string;
  order_index: number | null;
};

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

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const dayMon = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()} ${MES[d.getMonth()]}`;
};
const isNew = (m: Material) => Date.now() - new Date(m.created_at).getTime() < NEW_MS;
const kindOf = (m: Material): "file" | "video" | "link" =>
  m.material_type === "video" ? "video" : m.material_type === "link" ? "link" : "file";
const extOf = (m: Material) => {
  const k = kindOf(m);
  if (k === "video") return "VÍDEO";
  if (k === "link") return "LINK";
  return fileExt(m.file_name || m.file_path || "arquivo");
};
const metaOf = (m: Material) => {
  const k = kindOf(m);
  const first =
    k === "file"
      ? fileSizeLabel(m.file_size)
      : k === "video"
        ? m.external_url && embedUrl(m.external_url)
          ? "toca no portal"
          : `abre em ${hostLabel(m.external_url || "")}`
        : "site externo";
  return [first, dayMon(m.created_at)].filter(Boolean).join(" · ");
};

export default function ExtraMaterialsPage() {
  const [items, setItems] = useState<Material[] | null>(null);
  const [error, setError] = useState(false);
  const [cat, setCat] = useState("todos");
  const [q, setQ] = useState("");
  const [video, setVideo] = useState<Material | null>(null);

  const load = async () => {
    setError(false);
    const { data, error: err } = await supabase.from("extra_materials").select("*").order("order_index", { ascending: true });
    if (err) {
      setError(true);
      return;
    }
    setItems((data || []) as Material[]);
  };
  useEffect(() => {
    void load();
  }, []);

  const nq = norm(q.trim());
  const match = (m: Material) => !nq || norm(`${m.title} ${m.description || ""} ${CAT_LABEL[m.category] || m.category}`).includes(nq);

  // Categorias conhecidas na ordem do desenho; categorias novas da gestão entram no fim.
  const catList = useMemo(() => {
    const known = CATS.filter(([id]) => items?.some((m) => m.category === id));
    const extra = [...new Set((items || []).map((m) => m.category))].filter((c) => !CAT_LABEL[c]).map((c) => [c, c] as [string, string]);
    return [...known, ...extra];
  }, [items]);

  const sections = catList
    .filter(([id]) => cat === "todos" || id === cat)
    .map(([id, label]) => ({ id, label, rows: (items || []).filter((m) => m.category === id && match(m)) }))
    .filter((s) => s.rows.length > 0);

  const recent = (items || [])
    .filter(isNew)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, 5);

  const open = (m: Material) => {
    if (kindOf(m) === "video" && m.external_url && embedUrl(m.external_url)) setVideo(m);
    else if (m.external_url) window.open(m.external_url, "_blank", "noopener,noreferrer");
  };

  return (
    <PageBody>
      <section className="flex flex-col gap-2.5">
        <span className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">
          Biblioteca da turma{items ? ` · ${items.length} ${items.length === 1 ? "material" : "materiais"}` : ""}
        </span>
        <h1 className="m-0 text-[34px] font-light leading-[1.05] tracking-[-0.03em] md:text-[52px]">Materiais extras</h1>
        <span className="text-[15px] text-ink-3">Leituras, vídeos e ferramentas que vão além das aulas.</span>
      </section>

      {error && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-destructive/30 bg-destructive-soft px-5 py-4 text-sm text-destructive">
          Não foi possível carregar os materiais.
          <button type="button" onClick={() => void load()} className="font-medium underline underline-offset-2">
            Tentar de novo
          </button>
        </div>
      )}

      {!items && !error && <div className="h-[420px] animate-pulse rounded-xl border border-border bg-card" aria-busy="true" aria-label="Carregando os materiais" />}

      {items && items.length === 0 && (
        <p className="m-0 rounded-xl border border-dashed border-[#D2CCBE] px-6 py-8 text-[15px] text-ink-3">
          Ainda não há materiais extras publicados. Os materiais de cada aula ficam em{" "}
          <Link to="/dashboard/aulas" className="font-medium text-primary">
            Aulas
          </Link>
          .
        </p>
      )}

      {items && items.length > 0 && (
        <>
          <div className="flex flex-col gap-3.5">
            <label className="relative block max-w-[560px]">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar por título, autor ou assunto"
                aria-label="Buscar materiais"
                className="h-12 w-full rounded-[10px] border border-input bg-card pl-[46px] pr-11 text-[15px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary [&::-webkit-search-cancel-button]:hidden"
              />
              {q && (
                <button
                  type="button"
                  onClick={() => setQ("")}
                  aria-label="Limpar busca"
                  className="absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-lg text-ink-3 hover:bg-secondary"
                >
                  <X className="h-[15px] w-[15px]" />
                </button>
              )}
            </label>
            <div role="tablist" aria-label="Categorias" className="flex flex-wrap gap-2">
              {[["todos", "Todos"] as [string, string], ...catList].map(([id, label]) => {
                const on = id === cat;
                const n = items.filter((m) => (id === "todos" || m.category === id) && match(m)).length;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setCat(id)}
                    className={cn(
                      "flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13.5px] transition-colors",
                      on ? "border-primary bg-primary text-white" : "border-input bg-card text-ink-2 hover:bg-secondary",
                    )}
                  >
                    {label}
                    <span className={cn("font-mono text-[11px]", on ? "text-gold-light" : "text-muted-foreground")}>{n}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <section className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="flex min-w-0 flex-col gap-7">
              {sections.map((s) => (
                <div key={s.id} className="flex flex-col gap-2.5">
                  <div className="flex items-baseline justify-between">
                    <h2 className="m-0 text-lg font-semibold">{s.label}</h2>
                    <span className="font-mono text-[11.5px] text-muted-foreground">
                      {s.rows.length} {s.rows.length === 1 ? "material" : "materiais"}
                    </span>
                  </div>
                  <div className="rounded-xl border border-border bg-card px-4 sm:px-5">
                    {s.rows.map((m, i) => {
                      const k = kindOf(m);
                      return (
                        <div key={m.id} className={cn("flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:gap-[18px]", i > 0 && "border-t border-line-soft")}>
                          <div className="flex min-w-0 flex-grow gap-3.5 sm:gap-[18px]">
                            <span
                              className={cn(
                                "w-11 shrink-0 pt-0.5 font-mono text-[10.5px] tracking-[0.04em]",
                                k === "video" ? "text-[#2C4A80]" : k === "link" ? "text-[#3C5646]" : "text-gold-ink",
                              )}
                            >
                              {extOf(m)}
                            </span>
                            <span className="flex min-w-0 flex-grow flex-col gap-1">
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="text-[15px] font-semibold">{m.title}</span>
                                {isNew(m) && (
                                  <span className="rounded-full bg-[#F7EEDC] px-[7px] py-[3px] font-mono text-[10px] uppercase tracking-[0.06em] text-[#6B4E17]">
                                    Novo
                                  </span>
                                )}
                              </span>
                              {m.description && <span className="text-[13.5px] leading-normal text-ink-3">{m.description}</span>}
                              <span className="font-mono text-[11px] text-muted-foreground">{metaOf(m)}</span>
                            </span>
                          </div>
                          <div className="pl-[58px] sm:pl-0">
                            {k === "file" ? (
                              m.file_path && (
                                <a
                                  href={fileDownloadUrl(m.file_path, m.file_name || m.title)}
                                  download={m.file_name || m.title}
                                  aria-label={`Baixar ${m.title}`}
                                  className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-[13.5px] text-ink-2 transition-colors hover:bg-secondary"
                                >
                                  <Download className="h-[15px] w-[15px]" />
                                  Baixar
                                </a>
                              )
                            ) : (
                              <button
                                type="button"
                                onClick={() => open(m)}
                                className="flex h-10 shrink-0 items-center gap-2 rounded-lg border border-border bg-card px-3.5 text-[13.5px] text-ink-2 transition-colors hover:bg-secondary"
                              >
                                {k === "video" ? "Assistir" : "Abrir site"}
                                {!(k === "video" && m.external_url && embedUrl(m.external_url)) && <ExternalLink className="h-3.5 w-3.5" />}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
              {sections.length === 0 && (
                <div className="flex flex-col gap-1.5 rounded-xl border border-dashed border-[#D2CCBE] px-7 py-9">
                  <span className="text-base font-semibold">{q ? `Nada encontrado para “${q}”.` : "Nenhum material nesta categoria."}</span>
                  <span className="text-sm text-ink-3">Tente outra palavra, ou procure também em Aulas: os materiais de cada aula ficam lá.</span>
                </div>
              )}
            </div>

            {/* No desktop, desce a altura do título da seção (28px de linha + 10px de espaço)
                para o primeiro quadro da direita alinhar com o primeiro quadro da lista. */}
            <aside className="flex flex-col gap-5 lg:pt-[38px]">
              {recent.length > 0 && (
                <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card px-6 pb-3.5 pt-[22px]">
                  <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-gold-ink">Recém-adicionados</span>
                  {recent.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setCat(m.category);
                        setQ("");
                      }}
                      className="-mx-2 flex flex-col gap-[3px] rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-subtle"
                    >
                      <span className="text-sm font-medium">{m.title}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {CAT_LABEL[m.category] || m.category} · {dayMon(m.created_at)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex flex-col gap-1.5 rounded-xl border border-dashed border-[#D2CCBE] px-5 py-[18px]">
                <span className="text-[14.5px] font-semibold">Procurando o material de uma aula?</span>
                <span className="text-[13.5px] leading-normal text-ink-3">Slides e textos de leitura ficam na própria aula.</span>
                <Link to="/dashboard/aulas" className="pt-0.5 text-[13.5px] font-medium text-primary hover:text-gold-dark">
                  Ir para Aulas →
                </Link>
              </div>
            </aside>
          </section>
        </>
      )}

      <SidePanel open={!!video} onOpenChange={(o) => !o && setVideo(null)} label="Vídeo" width={720}>
        {video && (
          <div className="flex flex-col gap-4">
            <h2 className="m-0 text-[24px] font-medium leading-[1.2] tracking-[-0.02em]">{video.title}</h2>
            {video.description && <p className="m-0 text-[14.5px] leading-[1.55] text-ink-3">{video.description}</p>}
            <VideoBlock url={video.external_url!} title={video.title} />
          </div>
        )}
      </SidePanel>
    </PageBody>
  );
}
