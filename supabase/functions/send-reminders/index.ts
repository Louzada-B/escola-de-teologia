import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { PushGoneError, sendWebPush } from "./webpush.ts";
import { notifyAdmin, notifyEmailWrap, toAsciiSubject, cleanHtml } from "../_shared/notify.ts";
import { SITE_URL } from "../_shared/site.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const serviceKey  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const smtpUser    = Deno.env.get("SMTP_USER")!;
const smtpPass    = Deno.env.get("SMTP_PASS")!;
const smtpHost    = Deno.env.get("SMTP_HOST")!;
const smtpPort    = Number(Deno.env.get("SMTP_PORT") ?? "465");
const vapidPub    = Deno.env.get("VAPID_PUBLIC_KEY") || "BPp1QQmJdq77A3OZClICx0U6NPWlj2gOF4jj6x0JQHmOnQJ5HpC1LZ1ts2aS26ID_FrGxpWXc-_1mss1KnMIc2k";
const vapidPriv   = Deno.env.get("VAPID_PRIVATE_KEY")!;

// A chave privada VAPID pode estar guardada de dois jeitos: o valor "cru" de
// 32 bytes (o que geradores como o do web-push mostram) ou em PKCS#8. Os dois
// viram o "d" em base64url que a assinatura usa.
async function getRawPrivateKey(): Promise<string> {
  const clean = vapidPriv.trim().replace(/^-----[^-]+-----|-----[^-]+-----$/g, "").replace(/\s+/g, "");
  const pad = "=".repeat((4 - (clean.length % 4)) % 4);
  const b64 = (clean + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  if (bytes.length === 32) {
    return btoa(String.fromCharCode(...bytes)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  }
  const key = await crypto.subtle.importKey("pkcs8", bytes.buffer, { name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
  const jwk = await crypto.subtle.exportKey("jwk", key) as JsonWebKey;
  return jwk.d!;
}
const vapidEmail  = `mailto:${Deno.env.get("SMTP_USER")}`;


async function sendPush(admin: ReturnType<typeof createClient>, userIds: string[], title: string, body: string, url: string) {
  if (!vapidPriv) {
    console.warn("[sendPush] VAPID_PRIVATE_KEY não configurada; push não enviado");
    return;
  }
  const { data: subs } = await admin
    .from("push_subscriptions").select("endpoint, p256dh, auth").in("user_id", userIds);
  if (!subs?.length) return;
  let ok = 0;

  // O push é aberto pelo próprio portal onde o aparelho foi ativado, então vai só
  // o caminho: assim o link fica no mesmo endereço (produção, preview ou outro domínio).
  let path = url;
  try {
    const u = new URL(url);
    path = `${u.pathname}${u.search}${u.hash}`;
  } catch { /* já é um caminho */ }
  const payload = JSON.stringify({ title, body, url: path, icon: "/pwa-192x192.png" });
  let privRaw: string;
  try {
    privRaw = await getRawPrivateKey();
  } catch (err: any) {
    // Só o formato, nunca o valor.
    const v = vapidPriv.trim();
    const shape = v.startsWith("{") ? "JSON" : v.startsWith("-----") ? "PEM" : /^[A-Za-z0-9_\-+/=]+$/.test(v) ? "base64" : "outro";
    console.error(`[sendPush] VAPID_PRIVATE_KEY em formato inválido (${shape}, ${v.length} caracteres; esperado: 32 bytes em base64url ou PKCS#8):`, err?.message);
    return;
  }

  for (const sub of subs) {
    try {
      await sendWebPush({
        endpoint: sub.endpoint,
        p256dh: sub.p256dh,
        auth: sub.auth,
        vapidPublicKey: vapidPub,
        vapidPrivateKeyRaw: privRaw,
        vapidSubject: vapidEmail,
        payload,
      });
      await admin.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("endpoint", sub.endpoint);
      ok++;
    } catch (err: any) {
      console.error("[sendPush] erro:", err?.message);
      // Remove assinaturas que não existem mais (HTTP 404/410)
      if (err instanceof PushGoneError) {
        await admin.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
      }
    }
  }
  console.log(`[sendPush] ${ok}/${subs.length} aparelhos`);
}

// Assunto sem acento, sem nenhuma codificação MIME. Depois de várias
// tentativas de codificar corretamente (deixar a lib codificar sozinha,
// RFC 2047 manual, reforço via header -- nenhuma funcionou, confirmado em
// teste real), o caminho seguro é não precisar de codificação nenhuma.

// Guarda a conexão SMTP atual num objeto mutável, não numa variável comum --
// assim, quando uma falha exige trocar de conexão no meio do lote, TODOS os
// envios seguintes (não só a própria tentativa que falhou) já usam a nova,
// em vez de continuar em cima de uma conexão que pode ter ficado num estado
// ruim.
interface ConnHolder {
  // Aberta só no primeiro e-mail. Abrir no começo de toda chamada (o cron de
  // presença roda a cada minuto, quase sempre sem e-mail) e fechar antes do
  // handshake terminar deixava um erro solto ("Interrupted: operation
  // canceled") que derrubava o worker; a chamada seguinte recebia 503.
  client: SMTPClient | null;
}

function smtp(conn: ConnHolder): SMTPClient {
  if (!conn.client) conn.client = newSmtpClient();
  return conn.client;
}

function newSmtpClient(): SMTPClient {
  return new SMTPClient({
    connection: { hostname: smtpHost, port: smtpPort, tls: true,
      auth: { username: smtpUser, password: smtpPass } },
    debug: { encodeLB: true },
  });
}

async function sendEmail(conn: ConnHolder, to: string, subject: string, html: string) {
  const params = {
    from: `Forma\u00e7\u00e3o Teol\u00f3gica <${smtpUser}>`,
    to,
    // ATENÇÃO: toAsciiSubject removido de propósito, teste combinado com o
    // Bruno pra confirmar se assunto acentuado funciona agora. Reavaliar
    // depois do teste -- se corromper de novo, volta o toAsciiSubject aqui.
    subject,
    html,
  };
  try {
    await smtp(conn).send(params);
  } catch (err: any) {
    const msg = String(err?.message || "");
    // Código 4xx = erro temporário do lado do servidor (o próprio SMTP pede
    // pra tentar de novo depois). Depois de UMA falha no meio do envio, a
    // conexão pode ficar num estado inconsistente pra reuso ("datamode ...
    // connection not recoverable", visto em teste real) -- por isso a nova
    // tentativa abre uma conexão de verdade nova, não reaproveita a mesma.
    if (/\b4\d{2}\b/.test(msg)) {
      console.warn(`[sendEmail] erro tempor\u00e1rio pra ${to}, abrindo conex\u00e3o nova e tentando de novo em 3s:`, msg);
      try { await conn.client?.close(); } catch (_) { /* já pode estar quebrada */ }
      await new Promise((r) => setTimeout(r, 3000));
      conn.client = newSmtpClient();
      await conn.client.send(params);
    } else {
      throw err;
    }
  }
}

function emailWrap(body: string) {
  return `
<div style="font-family:Arial,Helvetica,sans-serif;background:#f0f4f8;padding:24px;">
<div style="background:#fff;border-radius:8px;max-width:520px;margin:0 auto;overflow:hidden;">
  <div style="background:#1a2e52;padding:28px 40px 24px;text-align:center;">
    <h1 style="color:#fff;font-size:18px;font-weight:700;margin:0;">Forma\u00e7\u00e3o Teol\u00f3gica</h1>
    <p style="color:#8fabd4;font-size:11px;margin:4px 0 0;letter-spacing:1px;text-transform:uppercase;">Portal Acad\u00eamico</p>
  </div>
  <div style="padding:32px 40px;">${cleanHtml(body)}</div>
  <div style="background:#f8f9fb;border-top:1px solid #e8ecf1;padding:16px 40px;text-align:center;">
    <p style="color:#8a9ab0;font-size:11px;margin:0;">Este \u00e9 um e-mail autom\u00e1tico, por favor n\u00e3o responda.</p>
  </div>
</div>
</div>`;
}

// Monta um índice das turmas ativas + quem está matriculado em cada uma.
// Usado pra resolver "quais alunos realmente enxergam essa aula/questionário",
// em vez de mandar lembrete pra qualquer aluno de qualquer turma ativa —
// isso evita notificar aluno de uma turma sobre conteúdo de outra turma
// (fica mais crítico ainda quando existir mais de uma turma ativa ao mesmo
// tempo, ou cursos diferentes).
async function buildCohortIndex(admin: ReturnType<typeof createClient>) {
  const { data: activeCohorts } = await admin
    .from("cohorts").select("id, start_date, end_date").eq("is_active", true);

  const activeCohortIds = new Set((activeCohorts || []).map((c: any) => c.id));
  // Só as turmas ativas: a tabela inteira passa do limite de 1.000 linhas da API
  // com algumas turmas e os alunos excedentes ficariam sem lembrete.
  const { data: cohortStudents } = activeCohortIds.size
    ? await admin.from("cohort_students").select("user_id, cohort_id").in("cohort_id", [...activeCohortIds])
    : { data: [] };
  const studentsByCohort: Record<string, Set<string>> = {};
  (cohortStudents || []).forEach((cs: any) => {
    if (!activeCohortIds.has(cs.cohort_id)) return;
    if (!studentsByCohort[cs.cohort_id]) studentsByCohort[cs.cohort_id] = new Set();
    studentsByCohort[cs.cohort_id].add(cs.user_id);
  });

  const allActiveStudentIds = new Set<string>();
  Object.values(studentsByCohort).forEach((set) => set.forEach((id) => allActiveStudentIds.add(id)));

  // Pra uma data (scheduled_date de aula), devolve o conjunto de alunos das
  // turmas ativas cujo período cobre essa data. Sem data (ex: quiz não
  // vinculado a nenhuma aula), cai no comportamento antigo: todo mundo de
  // turma ativa -- não dá pra restringir melhor sem uma data de referência.
  function studentsForDate(dateStr: string | null): Set<string> {
    if (!dateStr) return allActiveStudentIds;
    const relevantCohortIds = (activeCohorts || [])
      .filter((c: any) => dateStr >= c.start_date && dateStr <= c.end_date)
      .map((c: any) => c.id);
    const result = new Set<string>();
    relevantCohortIds.forEach((cid: string) => {
      (studentsByCohort[cid] || new Set()).forEach((id) => result.add(id));
    });
    return result;
  }

  return { allActiveStudentIds, studentsForDate };
}

// O servidor (Deno Deploy) roda em UTC por padrão -- new Date().getHours()/
// toISOString() sem conversão explícita dão a hora ERRADA pra qualquer
// lógica que dependa do horário local (GMT-3). Esse helper pega a data e a
// hora reais de São Paulo, não a hora crua do servidor.
function nowInSaoPaulo(): { dateStr: string; minutesSinceMidnight: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return {
    dateStr: `${get("year")}-${get("month")}-${get("day")}`,
    minutesSinceMidnight: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

// ── LEMBRETE 1: Questionário fechando hoje às 9h ─────────────────
async function remindQuizzes(admin: ReturnType<typeof createClient>, conn: ConnHolder, testEmail?: string) {
  const { dateStr: todayStr } = nowInSaoPaulo();

  // Quizzes cujo available_until é hoje
  const { data: quizzes } = await admin
    .from("quizzes")
    .select("id, title, available_until, lesson_id")
    .gte("available_until", `${todayStr}T00:00:00-03:00`)
    .lte("available_until", `${todayStr}T23:59:59-03:00`);

  if (!quizzes?.length) return { sent: 0 };

  // Quem já respondeu cada quiz
  const quizIds = quizzes.map((q: any) => q.id);
  const { data: responses } = await admin
    .from("quiz_responses").select("user_id, quiz_id").in("quiz_id", quizIds);

  const answeredMap: Record<string, Set<string>> = {};
  (responses || []).forEach((r: any) => {
    if (!answeredMap[r.quiz_id]) answeredMap[r.quiz_id] = new Set();
    answeredMap[r.quiz_id].add(r.user_id);
  });

  // Data da aula de cada quiz (pra resolver a turma certa) -- quiz sem
  // lesson_id fica sem data, cai no fallback "todo mundo" do helper.
  const lessonIds = [...new Set(quizzes.filter((q: any) => q.lesson_id).map((q: any) => q.lesson_id))];
  const { data: lessonsData } = lessonIds.length
    ? await admin.from("lessons").select("id, scheduled_date").in("id", lessonIds)
    : { data: [] as any[] };
  const lessonDateMap: Record<string, string> = {};
  (lessonsData || []).forEach((l: any) => { lessonDateMap[l.id] = l.scheduled_date; });

  const { allActiveStudentIds, studentsForDate } = await buildCohortIndex(admin);
  if (!allActiveStudentIds.size) return { sent: 0 };

  // Perfis de todo mundo que pode ser relevante em algum dos quizzes de hoje
  const relevantIdsUnion = new Set<string>();
  for (const quiz of quizzes) {
    const dateStr = quiz.lesson_id ? lessonDateMap[quiz.lesson_id] : null;
    studentsForDate(dateStr).forEach((id) => relevantIdsUnion.add(id));
  }
  const { data: profiles } = await admin
    .from("profiles").select("id, full_name, email").in("id", [...relevantIdsUnion]);
  const profileById: Record<string, any> = {};
  (profiles || []).forEach((p: any) => { profileById[p.id] = p; });

  let sent = 0;
  const emailsSent: string[] = [];
  for (const quiz of quizzes) {
    const answeredIds = answeredMap[quiz.id] || new Set();
    const deadline = new Date(quiz.available_until).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
    const dateStr = quiz.lesson_id ? lessonDateMap[quiz.lesson_id] : null;
    const relevantIds = studentsForDate(dateStr);
    let pendingProfiles = [...relevantIds]
      .filter((id) => !answeredIds.has(id))
      .map((id) => profileById[id])
      .filter(Boolean);

    // Modo de teste: mesma lógica de "quem está pendente" de sempre, só que
    // restrito a um único e-mail -- não dispara pra mais ninguém da turma.
    if (testEmail) {
      pendingProfiles = pendingProfiles.filter((p: any) => p.email?.toLowerCase() === testEmail.toLowerCase());
    }

    for (const profile of pendingProfiles) {
      if (!profile.email) continue;
      const body = `
        <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 16px;">
          Ol\u00e1, <strong style="color:#1a2e52;">${profile.full_name || "aluno(a)"}</strong>!
        </p>
        <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 16px;">
          O <strong>${quiz.title}</strong> fecha hoje \u00e0s <strong>${deadline}</strong>.
          Voc\u00ea ainda n\u00e3o respondeu — acesse o portal antes que o prazo encerre.
        </p>
        <div style="text-align:center;margin:24px 0;">
          <a href="${SITE_URL}/dashboard/questionarios"
             style="background:#1a2e52;color:#fff;padding:12px 32px;border-radius:6px;font-size:14px;font-weight:600;text-decoration:none;">
            Responder agora
          </a>
        </div>`;
      try {
        await sendEmail(conn, profile.email, "Lembrete: question\u00e1rio fecha hoje", emailWrap(body));
        await sendPush(admin, [profile.id], "Questionário fecha hoje!", `${quiz.title} — encerra às ${deadline}`, `${SITE_URL}/dashboard/questionarios?quiz=${quiz.id}`);
        sent++;
        emailsSent.push(profile.email);
      } catch (err: any) {
        // Isola a falha -- um envio ruim não pode travar o resto da fila
        console.error("[remindQuizzes] falha ao enviar pra", profile.email, ":", err?.message);
      }
    }
  }
  return { sent, emails: emailsSent };
}

// ── LEMBRETE 4: Leitura pendente da aula de hoje ──────────────────
async function remindReading(admin: ReturnType<typeof createClient>, conn: ConnHolder, testEmail?: string) {
  const { dateStr: todayStr } = nowInSaoPaulo();

  // Aulas de hoje com leitura obrigatória cadastrada
  const { data: lessons } = await admin
    .from("lessons")
    .select("id, title, required_reading, start_time")
    .eq("scheduled_date", todayStr)
    .not("required_reading", "is", null);

  if (!lessons?.length) return { sent: 0 };

  const lessonIds = lessons.map((l: any) => l.id);
  const { data: confs } = await admin
    .from("reading_confirmations")
    .select("user_id, lesson_id")
    .in("lesson_id", lessonIds);

  const confirmedMap: Record<string, Set<string>> = {};
  (confs || []).forEach((c: any) => {
    if (!confirmedMap[c.lesson_id]) confirmedMap[c.lesson_id] = new Set();
    confirmedMap[c.lesson_id].add(c.user_id);
  });

  const { allActiveStudentIds, studentsForDate } = await buildCohortIndex(admin);
  if (!allActiveStudentIds.size) return { sent: 0 };

  const relevantIds = studentsForDate(todayStr);
  const { data: profiles } = await admin
    .from("profiles").select("id, full_name, email").in("id", [...relevantIds]);
  const profileById: Record<string, any> = {};
  (profiles || []).forEach((p: any) => { profileById[p.id] = p; });

  let sent = 0;
  const emailsSent: string[] = [];
  for (const lesson of lessons) {
    const confirmedIds = confirmedMap[lesson.id] || new Set();
    let pendingProfiles = [...relevantIds]
      .filter((id) => !confirmedIds.has(id))
      .map((id) => profileById[id])
      .filter(Boolean);

    if (testEmail) {
      pendingProfiles = pendingProfiles.filter((p: any) => p.email?.toLowerCase() === testEmail.toLowerCase());
    }

    const deadline = lesson.start_time ? lesson.start_time.slice(0, 5) : null;

    for (const profile of pendingProfiles) {
      if (!profile.email) continue;
      const body = `
        <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 16px;">
          Ol\u00e1, <strong style="color:#1a2e52;">${profile.full_name || "aluno(a)"}</strong>!
        </p>
        <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 16px;">
          A leitura de hoje (<strong>${lesson.required_reading}</strong>) precisa ser confirmada
          ${deadline ? `antes da aula come\u00e7ar, \u00e0s <strong>${deadline}</strong>` : "antes do in\u00edcio da aula"}.
          Voc\u00ea ainda n\u00e3o confirmou — acesse o portal e marque como lida.
        </p>
        <div style="text-align:center;margin:24px 0;">
          <a href="${SITE_URL}/dashboard/leitura"
             style="background:#1a2e52;color:#fff;padding:12px 32px;border-radius:6px;font-size:14px;font-weight:600;text-decoration:none;">
            Confirmar leitura
          </a>
        </div>`;
      try {
        await sendEmail(conn, profile.email, "Lembrete: confirme sua leitura de hoje", emailWrap(body));
        await sendPush(admin, [profile.id], "Confirme sua leitura!", lesson.required_reading, `${SITE_URL}/dashboard/leitura?leitura=${lesson.id}`);
        sent++;
        emailsSent.push(profile.email);
      } catch (err: any) {
        console.error("[remindReading] falha ao enviar pra", profile.email, ":", err?.message);
      }
    }
  }
  return { sent, emails: emailsSent };
}

// ── LEMBRETE 2: Presença pendente 1h após início da aula ─────────
async function remindAttendance(admin: ReturnType<typeof createClient>, conn: ConnHolder, force = false, testEmail?: string) {
  const { dateStr: todayStr, minutesSinceMidnight: nowMins } = nowInSaoPaulo();

  // Aulas de hoje com start_time definido
  const { data: lessons } = await admin
    .from("lessons")
    .select("id, title, start_time, module_id")
    .eq("scheduled_date", todayStr)
    .not("start_time", "is", null);

  if (!lessons?.length) return { sent: 0 };

  // Filtra aulas cujo start_time + 1h = agora (±5 min de tolerância).
  // Com force=true (disparo manual), ignora a janela e pega qualquer aula
  // de hoje que já passou de 1h desde o início — usado pra recuperar um
  // aviso perdido (ex: cron ficou desligado durante a janela normal).
  const targetLessons = (lessons || []).filter((l: any) => {
    if (!l.start_time) return false;
    const [h, m] = l.start_time.split(":").map(Number);
    const startMins = h * 60 + m;
    const targetMins = startMins + 60; // 1h depois
    if (force) return nowMins >= targetMins;
    return Math.abs(nowMins - targetMins) <= 5;
  });

  if (!targetLessons.length) return { sent: 0 };

  const lessonIds = targetLessons.map((l: any) => l.id);

  // Alunos das turmas ativas cujo período cobre a data de hoje (mesma lógica
  // do Lembrete 1) -- como toda aula desse laço é de hoje, o conjunto é o
  // mesmo pra todas elas, calculado uma vez só.
  const { studentsForDate } = await buildCohortIndex(admin);
  const activeStudentIds = [...studentsForDate(todayStr)];
  if (!activeStudentIds.length) return { sent: 0 };

  // Quem já registrou presença
  const { data: attended } = await admin
    .from("attendance_records")
    .select("user_id, lesson_id")
    .in("lesson_id", lessonIds)
    .in("user_id", activeStudentIds);

  const attendedSet = new Set((attended || []).map((a: any) => `${a.user_id}:${a.lesson_id}`));

  const { data: profiles } = await admin
    .from("profiles").select("id, full_name, email").in("id", activeStudentIds);

  let sent = 0;
  const emailsSent: string[] = [];
  for (const lesson of targetLessons) {
    let pendingProfiles = (profiles || []).filter(
      (p: any) => !attendedSet.has(`${p.id}:${lesson.id}`) && p.email
    );
    if (testEmail) {
      pendingProfiles = pendingProfiles.filter((p: any) => p.email?.toLowerCase() === testEmail.toLowerCase());
    }
    for (const profile of pendingProfiles) {
      const body = `
        <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 16px;">
          Ol\u00e1, <strong style="color:#1a2e52;">${profile.full_name || "aluno(a)"}</strong>!
        </p>
        <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 16px;">
          Percebemos que voc\u00ea ainda n\u00e3o registrou sua presen\u00e7a na aula de hoje:
          <strong>${lesson.title}</strong>. Ainda h\u00e1 tempo — acesse o portal agora.
        </p>
        <div style="text-align:center;margin:24px 0;">
          <a href="${SITE_URL}/dashboard"
             style="background:#1a2e52;color:#fff;padding:12px 32px;border-radius:6px;font-size:14px;font-weight:600;text-decoration:none;">
            Registrar presen\u00e7a
          </a>
        </div>`;
      try {
        await sendEmail(conn, profile.email, "Lembrete: registre sua presenca", emailWrap(body));
        await sendPush(admin, [profile.id], "Registre sua presen\u00e7a!", lesson.title, `${SITE_URL}/dashboard`);
        sent++;
        emailsSent.push(profile.email);
      } catch (err: any) {
        console.error("[remindAttendance] falha ao enviar pra", profile.email, ":", err?.message);
      }
    }
  }
  return { sent, emails: emailsSent };
}

// ── LEMBRETE 3: TCC 4h antes do deadline ─────────────────────────
async function remindTCC(admin: ReturnType<typeof createClient>, conn: ConnHolder) {
  const now = new Date();

  // Cada turma tem o seu prazo (Lote G). Só avisa entre 3h45 e 4h15 do prazo de cada turma ativa.
  const { data: settingsRows } = await admin
    .from("tcc_settings").select("cohort_id, deadline, cohorts!inner(is_active)").eq("cohorts.is_active", true);

  const dueCohorts = ((settingsRows || []) as any[]).filter((r) => {
    if (!r.deadline) return false;
    const diffHours = (new Date(r.deadline).getTime() - now.getTime()) / (1000 * 60 * 60);
    return diffHours >= 3.75 && diffHours <= 4.25;
  });
  if (!dueCohorts.length) return { sent: 0 };
  const deadlineOf = new Map<string, Date>(dueCohorts.map((r) => [r.cohort_id, new Date(r.deadline)]));
  const cohortIds = [...deadlineOf.keys()];

  // Alunos dessas turmas sem TCC enviado na própria turma
  const [{ data: cohortStudents }, { data: submissions }] = await Promise.all([
    admin.from("cohort_students").select("user_id, cohort_id").in("cohort_id", cohortIds),
    admin.from("tcc_submissions").select("user_id, cohort_id").in("cohort_id", cohortIds),
  ]);
  const submitted = new Set((submissions || []).map((s: any) => `${s.cohort_id}:${s.user_id}`));
  const deadlineByStudent = new Map<string, Date>();
  (cohortStudents || []).forEach((cs: any) => {
    if (!submitted.has(`${cs.cohort_id}:${cs.user_id}`)) deadlineByStudent.set(cs.user_id, deadlineOf.get(cs.cohort_id)!);
  });
  const pendingStudentIds = [...deadlineByStudent.keys()];

  if (!pendingStudentIds.length) return { sent: 0 };

  const { data: profiles } = await admin
    .from("profiles").select("id, full_name, email").in("id", pendingStudentIds);

  let sent = 0;
  const emailsSent: string[] = [];
  for (const profile of (profiles || [])) {
    if (!profile.email) continue;
    const deadlineFmt = deadlineByStudent.get(profile.id)!.toLocaleString("pt-BR", {
      day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo",
    });
    const body = `
      <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 16px;">
        Ol\u00e1, <strong style="color:#1a2e52;">${profile.full_name || "aluno(a)"}</strong>!
      </p>
      <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 16px;">
        O prazo para entrega do TCC encerra em aproximadamente <strong>4 horas</strong>
        (${deadlineFmt}). Voc\u00ea ainda n\u00e3o enviou seu trabalho — acesse o portal agora.
      </p>
      <div style="text-align:center;margin:24px 0;">
        <a href="${SITE_URL}/dashboard/tcc"
           style="background:#1a2e52;color:#fff;padding:12px 32px;border-radius:6px;font-size:14px;font-weight:600;text-decoration:none;">
          Enviar TCC
        </a>
      </div>`;
    try {
      await sendEmail(conn, profile.email, "Lembrete: prazo do TCC em 4 horas!", emailWrap(body));
      await sendPush(admin, [profile.id], "TCC: prazo em 4 horas!", `Encerra ${deadlineFmt}`, `${SITE_URL}/dashboard/tcc`);
      sent++;
      emailsSent.push(profile.email);
    } catch (err: any) {
      console.error("[remindTCC] falha ao enviar pra", profile.email, ":", err?.message);
    }
  }
  return { sent, emails: emailsSent };
}

// ── Avisos ────────────────────────────────────────────────────────
// Destinatários de um aviso: alunos da turma do aviso; aviso sem turma = todos
// os alunos de turmas ativas (comportamento de antes).
async function studentsForAnnouncement(admin: ReturnType<typeof createClient>, cohortId: string | null): Promise<string[]> {
  if (cohortId) {
    const { data } = await admin.from("cohort_students").select("user_id").eq("cohort_id", cohortId);
    return [...new Set((data || []).map((r: any) => r.user_id))];
  }
  const { data } = await admin
    .from("cohort_students")
    .select("user_id, cohorts!inner(is_active)")
    .eq("cohorts.is_active", true);
  return [...new Set(((data || []) as any[]).map((cs: any) => cs.user_id))];
}

// Push para avisos agendados que acabaram de ativar
async function remindScheduledAnnouncements(admin: ReturnType<typeof createClient>) {
  // Aguarda 15s apos o horario agendado para garantir que o aviso ja esta visivel no app
  const fifteenSecAgo = new Date(Date.now() - 15 * 1000).toISOString();
  const { data: announcements } = await admin
    .from("announcements")
    .select("id, title, cohort_id")
    .lte("scheduled_at", fifteenSecAgo)
    .eq("push_sent", false);

  if (!announcements?.length) return { sent: 0 };

  let sent = 0;
  for (const ann of announcements as any[]) {
    const studentIds = await studentsForAnnouncement(admin, ann.cohort_id);
    if (studentIds.length) await sendPush(admin, studentIds, "Novo aviso publicado", ann.title, `${SITE_URL}/dashboard`);
    await admin.from("announcements").update({ push_sent: true } as any).eq("id", ann.id);
    sent++;
  }
  return { sent };
}

// Push de aviso publicado agora (chamado pela gestão). Título e turma vêm do
// banco, nunca do corpo da chamada.
async function notifyAnnouncement(admin: ReturnType<typeof createClient>, announcementId: string) {
  if (!announcementId) return { sent: 0, error: "announcement_id obrigatório" };
  const { data: ann } = await admin
    .from("announcements").select("id, title, cohort_id, scheduled_at").eq("id", announcementId).maybeSingle();
  if (!ann) return { sent: 0, error: "aviso não encontrado" };
  if (new Date((ann as any).scheduled_at).getTime() > Date.now()) return { sent: 0, error: "aviso ainda agendado" };

  const studentIds = await studentsForAnnouncement(admin, (ann as any).cohort_id);
  if (studentIds.length) await sendPush(admin, studentIds, "Novo aviso publicado", (ann as any).title, `${SITE_URL}/dashboard`);
  await admin.from("announcements").update({ push_sent: true } as any).eq("id", (ann as any).id);
  return { sent: studentIds.length };
}

// ── Questionário liberado (a cada 15 min, só push) ────────────────
async function notifyQuizOpen(admin: ReturnType<typeof createClient>) {
  const nowIso = new Date().toISOString();
  const { data: quizzes } = await admin
    .from("quizzes")
    .select("id, title, available_from, available_until, lesson_id")
    .is("open_notified_at", null)
    .lte("available_from", nowIso);
  if (!quizzes?.length) return { sent: 0 };

  const lessonIds = [...new Set(quizzes.filter((q: any) => q.lesson_id).map((q: any) => q.lesson_id))];
  const { data: lessonsData } = lessonIds.length
    ? await admin.from("lessons").select("id, scheduled_date").in("id", lessonIds)
    : { data: [] as any[] };
  const lessonDateMap: Record<string, string> = {};
  (lessonsData || []).forEach((l: any) => { lessonDateMap[l.id] = l.scheduled_date; });
  const { studentsForDate } = await buildCohortIndex(admin);

  let sent = 0;
  for (const quiz of quizzes as any[]) {
    // Marca primeiro: se o envio falhar no meio, ninguém recebe o mesmo aviso duas vezes.
    await admin.from("quizzes").update({ open_notified_at: nowIso } as any).eq("id", quiz.id);
    // Questionário que já fechou não gera aviso de "liberado".
    if (quiz.available_until && new Date(quiz.available_until).getTime() <= Date.now()) continue;

    const students = [...studentsForDate(quiz.lesson_id ? lessonDateMap[quiz.lesson_id] : null)];
    if (!students.length) continue;
    const until = quiz.available_until
      ? new Date(quiz.available_until).toLocaleString("pt-BR", {
          day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo",
        })
      : null;
    await sendPush(
      admin, students,
      `Questionário liberado: ${quiz.title}`,
      until ? `Responda até ${until}` : "Já pode responder no portal",
      `${SITE_URL}/dashboard/questionarios?quiz=${quiz.id}`,
    );
    sent += students.length;
  }
  return { sent };
}

// ── Lembrete manual da gestão ("Lembrar quem falta") ──────────────
// A tela da gestão escolhe os alunos; o texto é montado aqui a partir do
// assunto e do item (nada de texto livre vindo da tela). Só vai para alunos.
const NUDGES: Record<string, { table: string | null; title: (name: string) => string; push: string; path: (id: string) => string }> = {
  quiz:         { table: "quizzes",       title: (n) => `Questionário pendente: ${n}`, push: "Ainda dá tempo de responder.", path: (id) => `/dashboard/questionarios?quiz=${id}` },
  reading:      { table: "lessons",       title: (n) => `Leitura pendente: ${n}`,      push: "Confirme a leitura no portal.", path: (id) => `/dashboard/leitura?leitura=${id}` },
  tcc:          { table: null,            title: () => "TCC pendente",                  push: "Você ainda não enviou o seu TCC.", path: () => `/dashboard/tcc` },
  evaluation:   { table: null,            title: () => "Avaliação do curso pendente",   push: "Conte como foi a sua formação.", path: () => `/dashboard` },
  announcement: { table: "announcements", title: (n) => `Aviso: ${n}`,                  push: "Você ainda não abriu este aviso.", path: () => `/dashboard` },
  // Avaliação do TCC: o título sai do status gravado no banco, e só o dono do envio recebe.
  // Aviso a quem pediu na tela de turma encerrada: só vai para quem está na lista e ainda não foi avisado.
  next_cohort:  { table: null,            title: () => "Inscrições abertas para a próxima turma", push: "Fale com a coordenação da Formação Teológica para garantir a sua vaga.", path: () => `/dashboard` },
  tcc_review:   { table: "tcc_submissions", title: (st) => TCC_REVIEW_TITLE[st] || "Seu TCC foi avaliado", push: "Veja o comentário da gestão no portal.", path: () => `/dashboard/tcc` },
};
const TCC_REVIEW_TITLE: Record<string, string> = {
  approved: "Seu TCC foi aprovado",
  changes_requested: "Seu TCC precisa de ajustes",
  rejected: "Seu TCC foi avaliado",
};

async function nudge(admin: ReturnType<typeof createClient>, conn: ConnHolder, subject: string, refId: string | null, userIds: string[]) {
  const cfg = NUDGES[subject];
  if (!cfg) return { sent: 0, error: "assunto inválido" };
  if (!Array.isArray(userIds) || !userIds.length) return { sent: 0, error: "user_ids vazio" };
  if (userIds.length > 500) return { sent: 0, error: "lista grande demais" };

  let itemName = "";
  if (cfg.table) {
    if (!refId) return { sent: 0, error: "ref_id obrigatório" };
    const col = cfg.table === "lessons" ? "required_reading, title" : cfg.table === "tcc_submissions" ? "status, user_id" : "title";
    const { data: item } = await admin.from(cfg.table).select(col).eq("id", refId).maybeSingle();
    if (!item) return { sent: 0, error: "item não encontrado" };
    if (cfg.table === "tcc_submissions") {
      if (!["approved", "changes_requested", "rejected"].includes((item as any).status)) return { sent: 0, error: "TCC ainda não avaliado" };
      userIds = [(item as any).user_id];
      itemName = (item as any).status;
    } else {
      itemName = (item as any).required_reading || (item as any).title;
    }
  }

  if (subject === "next_cohort") {
    const { data: wanted } = await admin.from("next_cohort_interest").select("user_id").in("user_id", userIds).is("notified_at", null);
    userIds = (wanted || []).map((w: any) => w.user_id);
    if (!userIds.length) return { sent: 0 };
  }

  // Só alunos (nunca professor/admin), mesmo que a lista venha errada.
  const { data: profiles } = await admin
    .from("profiles").select("id, full_name, email").in("id", userIds).eq("role", "aluno");

  const title = cfg.title(itemName);
  const url = `${SITE_URL}${cfg.path(refId ?? "")}`;
  let sent = 0;
  const emailsSent: string[] = [];
  const sentIds: string[] = [];
  for (const profile of (profiles || []) as any[]) {
    const body = `
      <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 16px;">
        Olá, <strong style="color:#1a2e52;">${profile.full_name || "aluno(a)"}</strong>!
      </p>
      <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 16px;">${title}. ${cfg.push}</p>
      <div style="text-align:center;margin:24px 0;">
        <a href="${url}" style="background:#1a2e52;color:#fff;padding:12px 32px;border-radius:6px;font-size:14px;font-weight:600;text-decoration:none;">
          Abrir o portal
        </a>
      </div>`;
    try {
      if (profile.email) {
        await sendEmail(conn, profile.email, subject === "next_cohort" ? title : `Lembrete: ${title}`, emailWrap(body));
        emailsSent.push(profile.email);
      }
      await sendPush(admin, [profile.id], title, cfg.push, url);
      sent++;
      sentIds.push(profile.id);
    } catch (err: any) {
      console.error("[nudge] falha ao enviar pra", profile.email, ":", err?.message);
    }
  }
  if (subject === "next_cohort" && sent) {
    await admin.from("next_cohort_interest").update({ notified_at: new Date().toISOString() })
      .in("user_id", sentIds).is("notified_at", null);
  }
  return { sent, emails: emailsSent, label: title };
}

// ── Quem pode chamar ──────────────────────────────────────────────
// "service": agendador do banco (pg_cron), com a chave de serviço.
// "staff":   professor ou admin logado (telas da gestão).
// Qualquer outro chamador (inclusive a chave pública do portal ou um aluno) é recusado.
// Papel declarado no token. A assinatura já foi conferida pelo Supabase antes
// de a função rodar (verify_jwt = true, que precisa continuar ligado aqui).
function jwtRole(token: string): string | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    return JSON.parse(json)?.role ?? null;
  } catch {
    return null;
  }
}

async function authorize(req: Request): Promise<"service" | "staff" | null> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  // Comparar o texto da chave falhou no staging (a variável interna guarda outra
  // forma da chave de serviço); o papel no token validado é o critério certo.
  if (token === serviceKey || jwtRole(token) === "service_role") return "service";
  const userClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return null;
  const admin = createClient(supabaseUrl, serviceKey);
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).maybeSingle();
  return profile && ((profile as any).role === "admin" || (profile as any).role === "professor") ? "staff" : null;
}

// Tipos que a gestão pode disparar; o resto é só do agendador.
const STAFF_TYPES = new Set(["announcement", "nudge"]);

// ── Handler principal ─────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const caller = await authorize(req);
  const body = await req.json().catch(() => ({ type: "all" }));
  const { type, announcement_id: annId, force, test_email: testEmail, subject, ref_id: refId, user_ids: userIds } = body;
  if (!caller || (caller === "staff" && !STAFF_TYPES.has(type))) {
    return new Response(JSON.stringify({ error: "Não autorizado" }),
      { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  // Uma conexão SMTP só, reaproveitada por todos os e-mails desse disparo --
  // antes, cada e-mail abria/fechava sua própria conexão, e com muitos
  // alunos pendentes isso derrubava a conexão no meio do lote ("connection
  // reset"), travando a function inteira e deixando o resto da fila sem
  // receber. Guardada num "holder" mutável porque, se um envio falhar, a
  // conexão pode precisar ser trocada no meio do lote (ver sendEmail) --
  // fechada de propósito no finally, mesmo se algo der errado.
  const conn: ConnHolder = { client: null };

  try {
    const admin = createClient(supabaseUrl, serviceKey);
    const results: Record<string, any> = {};

    if (type === "quiz"       || type === "all") results.quiz       = await remindQuizzes(admin, conn, testEmail);
    if (type === "reading"    || type === "all") results.reading    = await remindReading(admin, conn, testEmail);
    if (type === "attendance" || type === "all") {
      results.attendance = await remindAttendance(admin, conn, force === true, testEmail);
      results.scheduledAnnouncements = await remindScheduledAnnouncements(admin);
    }
    if (type === "tcc"        || type === "all") results.tcc        = await remindTCC(admin, conn);
    if (type === "quiz_open")    results.quizOpen     = await notifyQuizOpen(admin);
    if (type === "announcement") results.announcement = await notifyAnnouncement(admin, annId || "");
    if (type === "nudge")        results.nudge        = await nudge(admin, conn, subject, refId ?? null, userIds);

    console.log("[send-reminders] caller:", caller, "type:", type, "results:", JSON.stringify(results));

    // Notificação resumo pro admin -- só quando realmente saiu algum e-mail
    // (não a cada verificação vazia do cron rodando em vazio).
    const groups: { label: string; emails: string[] }[] = [];
    if (results.quiz?.emails?.length) groups.push({ label: "Questionário fechando", emails: results.quiz.emails });
    if (results.reading?.emails?.length) groups.push({ label: "Leitura pendente", emails: results.reading.emails });
    if (results.attendance?.emails?.length) groups.push({ label: "Presença pendente", emails: results.attendance.emails });
    if (results.tcc?.emails?.length) groups.push({ label: "TCC — prazo próximo", emails: results.tcc.emails });
    if (results.nudge?.emails?.length) groups.push({ label: `Lembrete da gestão — ${results.nudge.label}`, emails: results.nudge.emails });

    if (groups.length > 0) {
      const now = new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });
      const sections = groups.map((g) => `
        <p style="margin:16px 0 4px;color:#1a2e52;"><strong>${g.label}</strong> (${g.emails.length}):</p>
        <ul style="margin:0 0 8px;padding-left:20px;color:#4a5568;">${g.emails.map((e) => `<li>${e}</li>`).join("")}</ul>
      `).join("");
      await notifyAdmin(
        "Lembretes automáticos enviados — Formação Teológica",
        notifyEmailWrap(`
          <p style="margin:0 0 12px;color:#1a2e52;"><strong>Lembretes enviados</strong></p>
          <p style="margin:0 0 4px;color:#4a5568;">Horário: ${now}</p>
          ${sections}
        `),
      );
    }

    return new Response(JSON.stringify({ ok: true, results }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err: any) {
    console.error("[send-reminders] erro:", err?.message);
    return new Response(JSON.stringify({ error: err?.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } finally {
    try {
      if (conn.client) await conn.client.close();
    } catch (_) {
      // conexão já pode estar fechada/quebrada nesse ponto -- ignora
    }
  }
});
