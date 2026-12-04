import { useEffect, useRef } from "react";
import jsPDF from "jspdf";

// Certificado de conclusão: o PDF e a prévia em HTML, iguais entre si.
// Usado pela gestão (emissão) e pelo aluno (Conclusão).

// ─── helpers ────────────────────────────────────────────────────────────────

function parseDateLocal(dateStr: string) {
  return new Date(dateStr + "T12:00:00");
}

function fmtDateBR(dateStr: string) {
  return parseDateLocal(dateStr).toLocaleDateString("pt-BR", {
    day: "2-digit", month: "long", year: "numeric",
  });
}

export function todayBR() {
  return new Date().toLocaleDateString("pt-BR", {
    day: "2-digit", month: "long", year: "numeric",
  });
}

// ─── PDF generation ─────────────────────────────────────────────────────────

export type CertificateCohort = { name: string; start_date: string; end_date: string };

/** Data por extenso do certificado: a da emissão, quando já existe; senão hoje. */
export function certificateDate(issuedAt?: string | null) {
  return issuedAt
    ? new Date(issuedAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" })
    : todayBR();
}

export async function generateCertificatePdf(
  student: { fullName: string },
  cohort: CertificateCohort,
  issuedAt?: string | null,
): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const W = 297, H = 210;

  const navy  = [26,  46,  82]  as [number,number,number];
  const gold  = [201, 168, 76]  as [number,number,number];
  const dark  = [44,  44,  44]  as [number,number,number];
  const mid   = [136, 136, 136] as [number,number,number];
  const light = [187, 187, 187] as [number,number,number];
  const cream = [250, 248, 244] as [number,number,number];

  // Cream background
  doc.setFillColor(...cream);
  doc.rect(0, 0, W, H, "F");

  // Outer gold border
  doc.setDrawColor(...gold);
  doc.setLineWidth(0.7);
  doc.rect(8, 6, W - 16, H - 12);

  // Inner gold border (thinner)
  doc.setLineWidth(0.25);
  doc.setDrawColor(gold[0], gold[1], gold[2]);
  doc.rect(12, 9, W - 24, H - 18);

  // Corner navy accents (L-shapes)
  const cSize = 8;
  doc.setDrawColor(...navy);
  doc.setLineWidth(0.8);
  // TL
  doc.line(7, 6 + cSize, 7, 6); doc.line(7, 6, 7 + cSize, 6);
  // TR
  doc.line(W - 7 - cSize, 6, W - 7, 6); doc.line(W - 7, 6, W - 7, 6 + cSize);
  // BL
  doc.line(7, H - 6 - cSize, 7, H - 6); doc.line(7, H - 6, 7 + cSize, H - 6);
  // BR
  doc.line(W - 7 - cSize, H - 6, W - 7, H - 6); doc.line(W - 7, H - 6, W - 7, H - 6 - cSize);

  // Ornament (dots)
  doc.setDrawColor(...gold);
  doc.setLineWidth(0.4);
  doc.line(W / 2 - 30, 20, W / 2 + 30, 20);
  doc.setFillColor(...gold);
  doc.circle(W / 2, 20, 0.8, "F");
  doc.circle(W / 2 - 8, 20, 0.5, "F");
  doc.circle(W / 2 + 8, 20, 0.5, "F");

  // Institution name
  doc.setFont("times", "bold");
  doc.setFontSize(16);
  doc.setTextColor(...navy);
  doc.text("ESCOLA DE TEOLOGIA BRASA CHURCH", W / 2, 33, { align: "center" });

  // Subtitle
  doc.setFont("times", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...gold);
  doc.text("F O R M A Ç Ã O   T E O L Ó G I C A", W / 2, 40, { align: "center" });

  // Gold divider 1
  doc.setDrawColor(...gold);
  doc.setLineWidth(0.4);
  doc.line(W / 2 - 55, 44, W / 2 + 55, 44);

  // Certificate title
  doc.setFont("times", "normal");
  doc.setFontSize(18);
  doc.setTextColor(...dark);
  doc.text("CERTIFICADO DE CONCLUSÃO", W / 2, 57, { align: "center" });

  // "Certificamos que"
  doc.setFont("times", "italic");
  doc.setFontSize(12);
  doc.setTextColor(...mid);
  doc.text("Certificamos que", W / 2, 71, { align: "center" });

  // Student name
  doc.setFont("times", "bold");
  doc.setFontSize(26);
  doc.setTextColor(...navy);
  doc.text(student.fullName, W / 2, 85, { align: "center" });

  // Name ornament
  doc.setDrawColor(...gold);
  doc.setLineWidth(0.6);
  doc.line(W / 2 - 30, 92, W / 2 + 30, 92);

  // Body
  const cohortName = cohort.name;
  const startDate  = fmtDateBR(cohort.start_date);
  const endDate    = fmtDateBR(cohort.end_date);

  doc.setFont("times", "normal");
  doc.setFontSize(12);
  doc.setTextColor(...dark);
  doc.text(
    `concluiu com êxito o curso de formação teológica — ${cohortName}`,
    W / 2, 103, { align: "center" }
  );
  doc.text(
    `no período de ${startDate} a ${endDate}`,
    W / 2, 112, { align: "center" }
  );

  doc.setFontSize(9);
  doc.setFont("times", "italic");
  doc.setTextColor(...light);
  doc.text(
    "tendo cumprido todos os requisitos estabelecidos pela instituição.",
    W / 2, 121, { align: "center" }
  );

  // Gold divider 2
  doc.setDrawColor(...gold);
  doc.setLineWidth(0.25);
  doc.line(W / 2 - 70, 131, W / 2 + 70, 131);

  // Date
  doc.setFont("times", "italic");
  doc.setFontSize(9);
  doc.setTextColor(...mid);
  doc.text(`Porto Alegre, ${certificateDate(issuedAt)}`, W / 2, 141, { align: "center" });

  // Signature
  doc.setDrawColor(...navy);
  doc.setLineWidth(0.4);
  doc.line(W / 2 - 38, 158, W / 2 + 38, 158);

  doc.setFont("times", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...navy);
  doc.text("ESCOLA DE TEOLOGIA BRASA CHURCH", W / 2, 164, { align: "center" });

  return doc;
}

// ─── HTML preview component ─────────────────────────────────────────────────
// Fiel ao PDF gerado: mesmas proporções, fontes e layout

export function CertificatePreview({
  student,
  cohort,
  issuedAt,
  shadow = true,
}: {
  student: { fullName: string };
  cohort: CertificateCohort;
  issuedAt?: string | null;
  shadow?: boolean;
}) {
  const startDate = fmtDateBR(cohort.start_date);
  const endDate   = fmtDateBR(cohort.end_date);
  const today     = certificateDate(issuedAt);
  const outerRef  = useRef<HTMLDivElement>(null);
  const nativeRef = useRef<HTMLDivElement>(null);

  // Escala: 960px representa 297mm → 1mm = 3.23px
  // Fontes em pt → px: 1pt = 0.353mm × 3.23 = 1.14px
  const s = (mm: number) => mm * 3.23;
  const pt = (p: number) => Math.round(p * 1.14);
  const f: React.CSSProperties = { fontFamily: "Georgia,'Times New Roman',serif", textAlign: "center", lineHeight: 1.2 };

  useEffect(() => {
    const outer = outerRef.current;
    const native = nativeRef.current;
    if (!outer || !native) return;
    const apply = () => {
      const sc = outer.offsetWidth / 960;
      native.style.transform = `scale(${sc})`;
      outer.style.height = `${679 * sc}px`;
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(outer);
    return () => ro.disconnect();
  }, []);

  return (
    <div style={{ width:"100%", overflow:"hidden", boxShadow: shadow ? "0 4px 24px rgba(0,0,0,.15)" : undefined, border: shadow ? undefined : "1px solid hsl(var(--border))", borderRadius:4 }}>
      <div ref={outerRef} style={{ width:"100%", overflow:"hidden" }}>
        <div
          ref={nativeRef}
          style={{ width:960, height:679, background:"#faf8f4", position:"relative", transformOrigin:"top left" }}
        >
          {/* Outer gold border */}
          <div style={{ position:"absolute", top:s(6), left:s(8), right:s(8), bottom:s(6), border:"2px solid #c9a84c", pointerEvents:"none" }} />
          {/* Inner gold border */}
          <div style={{ position:"absolute", top:s(9), left:s(12), right:s(12), bottom:s(9), border:"0.5px solid #c9a84c", opacity:.4, pointerEvents:"none" }} />
          {/* Corner navy L-shapes */}
          {([["top","left"],["top","right"],["bottom","left"],["bottom","right"]] as const).map(([v,h]) => (
            <div key={v+h} style={{
              position:"absolute", [v]:s(6)-1, [h]:s(8)-1,
              width:s(8), height:s(8),
              borderTop:    v==="top"    ? "2.5px solid #1a2e52" : undefined,
              borderBottom: v==="bottom" ? "2.5px solid #1a2e52" : undefined,
              borderLeft:   h==="left"   ? "2.5px solid #1a2e52" : undefined,
              borderRight:  h==="right"  ? "2.5px solid #1a2e52" : undefined,
              pointerEvents:"none",
            }} />
          ))}

          {/* Content — posições fiéis ao PDF (y em mm × 3.23) */}
          {/* Ornamento topo: linha gold com pontos em y=20mm */}
          <div style={{ position:"absolute", top:s(20)-1, left:"50%", transform:"translateX(-50%)", width:s(60), height:1, background:"linear-gradient(90deg,transparent,#c9a84c,transparent)" }} />
          <div style={{ position:"absolute", top:s(20)-3, left:"50%", transform:"translateX(-50%)", width:6, height:6, borderRadius:"50%", background:"#c9a84c" }} />
          <div style={{ position:"absolute", top:s(20)-2, left:`calc(50% - ${s(8)}px)`, width:4, height:4, borderRadius:"50%", background:"#c9a84c" }} />
          <div style={{ position:"absolute", top:s(20)-2, left:`calc(50% + ${s(8)-4}px)`, width:4, height:4, borderRadius:"50%", background:"#c9a84c" }} />

          {/* Instituição: baseline y=33mm */}
          <div style={{ ...f, position:"absolute", width:"100%", top:s(33)-pt(16), fontSize:pt(16), fontWeight:"bold", color:"#1a2e52", letterSpacing:5, textTransform:"uppercase" }}>
            ESCOLA DE TEOLOGIA BRASA CHURCH
          </div>

          {/* Subtítulo: baseline y=40mm */}
          <div style={{ ...f, position:"absolute", width:"100%", top:s(40)-pt(8), fontSize:pt(8)+2, color:"#c9a84c", letterSpacing:8 }}>
            F O R M A Ç Ã O &nbsp; T E O L Ó G I C A
          </div>

          {/* Divisor 1: y=44mm */}
          <div style={{ position:"absolute", top:s(44), left:"50%", transform:"translateX(-50%)", width:s(110), height:0.5, background:"linear-gradient(90deg,transparent,#c9a84c,transparent)" }} />

          {/* Título: baseline y=57mm */}
          <div style={{ ...f, position:"absolute", width:"100%", top:s(57)-pt(18), fontSize:pt(18), fontWeight:500, color:"#2c2c2c", letterSpacing:4 }}>
            CERTIFICADO DE CONCLUSÃO
          </div>

          {/* "Certificamos que": baseline y=71mm */}
          <div style={{ ...f, position:"absolute", width:"100%", top:s(71)-pt(12), fontSize:pt(12), fontStyle:"italic", color:"#888" }}>
            Certificamos que
          </div>

          {/* Nome: baseline y=85mm */}
          <div style={{ ...f, position:"absolute", width:"100%", top:s(85)-pt(26), fontSize:pt(26), fontWeight:"bold", color:"#1a2e52" }}>
            {student.fullName}
          </div>

          {/* Linha gold abaixo do nome: y=92mm */}
          <div style={{ position:"absolute", top:s(92), left:"50%", transform:"translateX(-50%)", width:s(60), height:1, background:"#c9a84c" }} />

          {/* Corpo 1: baseline y=103mm */}
          <div style={{ ...f, position:"absolute", width:"100%", top:s(103)-pt(12), fontSize:pt(12), color:"#444" }}>
            concluiu com êxito o curso de formação teológica — {cohort.name}
          </div>

          {/* Corpo 2: baseline y=112mm */}
          <div style={{ ...f, position:"absolute", width:"100%", top:s(112)-pt(12), fontSize:pt(12), color:"#555" }}>
            no período de {startDate} a {endDate}
          </div>

          {/* Requisitos: baseline y=121mm */}
          <div style={{ ...f, position:"absolute", width:"100%", top:s(121)-pt(9), fontSize:pt(9), fontStyle:"italic", color:"#bbb" }}>
            tendo cumprido todos os requisitos estabelecidos pela instituição.
          </div>

          {/* Divisor 2: y=131mm */}
          <div style={{ position:"absolute", top:s(131), left:"50%", transform:"translateX(-50%)", width:s(140), height:0.5, background:"linear-gradient(90deg,transparent,#c9a84c,transparent)" }} />

          {/* Data: baseline y=141mm */}
          <div style={{ ...f, position:"absolute", width:"100%", top:s(141)-pt(9), fontSize:pt(9), fontStyle:"italic", color:"#999" }}>
            Porto Alegre, {today}
          </div>

          {/* Linha assinatura: y=158mm */}
          <div style={{ position:"absolute", top:s(158), left:"50%", transform:"translateX(-50%)", width:s(76), height:0.5, background:"#1a2e52", opacity:.4 }} />

          {/* Assinatura: baseline y=164mm */}
          <div style={{ ...f, position:"absolute", width:"100%", top:s(164)-pt(8), fontSize:pt(8)+1, color:"#1a2e52", letterSpacing:2, textTransform:"uppercase" }}>
            Escola de Teologia Brasa Church
          </div>
        </div>
      </div>
    </div>
  );
}

