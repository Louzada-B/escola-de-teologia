import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";
import { toAsciiSubject, cleanHtml } from "./notify.ts";

import { SITE_URL } from "./site.ts";

// E-mail de boas-vindas com a senha provisória. Usado no convite
// (invite-student) e no reenvio pedido pelo próprio aluno (resend-welcome),
// para os dois mandarem exatamente o mesmo e-mail.
export async function sendWelcomeEmail(email: string, fullName: string, password: string) {
  const smtpUser = Deno.env.get("SMTP_USER")!;
  const smtpPass = Deno.env.get("SMTP_PASS")!;
  const smtpHost = Deno.env.get("SMTP_HOST")!;
  const smtpPort = Number(Deno.env.get("SMTP_PORT") ?? "465");

  const client = new SMTPClient({
    connection: { hostname: smtpHost, port: smtpPort, tls: true,
      auth: { username: smtpUser, password: smtpPass } },
  });

  const html = `
<div style="font-family:Arial,Helvetica,sans-serif;background:#f0f4f8;padding:24px;">
<div style="background:#ffffff;border-radius:8px;max-width:520px;margin:0 auto;overflow:hidden;">
<div style="background:#1a2e52;padding:32px 40px 28px;text-align:center;">
  <h1 style="color:#ffffff;font-size:20px;font-weight:700;margin:0;letter-spacing:0.5px;">Formação Teológica</h1>
  <p style="color:#8fabd4;font-size:12px;margin:4px 0 0;letter-spacing:1px;text-transform:uppercase;">Portal Acadêmico</p>
</div>
  <div style="padding:36px 40px;">
    <h2 style="color:#1a2e52;font-size:22px;font-weight:700;margin:0 0 12px;">Bem-vindo(a) à Formação Teológica!</h2>
    <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 20px;">Olá, <strong style="color:#1a2e52;">${fullName || "aluno(a)"}</strong>!</p>
    <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 20px;">Sua conta no <strong>Portal da Formação Teológica</strong> já está pronta. Use os dados abaixo para acessar:</p>

    <div style="background:#f7f8fa;border:1px solid #e8ecf1;border-radius:8px;padding:20px 24px;margin:0 0 24px;">
      <p style="margin:0 0 8px;font-size:13px;color:#8a9ab0;text-transform:uppercase;letter-spacing:0.5px;">E-mail</p>
      <p style="margin:0 0 18px;font-size:16px;color:#1a2e52;font-weight:600;">${email}</p>
      <p style="margin:0 0 8px;font-size:13px;color:#8a9ab0;text-transform:uppercase;letter-spacing:0.5px;">Senha provisória</p>
      <p style="margin:0;font-size:26px;color:#1a2e52;font-weight:700;letter-spacing:6px;">${password}</p>
    </div>

    <div style="text-align:center;margin:28px 0;">
      <a href="${SITE_URL}/auth" style="display:inline-block;background:#1a2e52;color:#ffffff;padding:14px 36px;border-radius:6px;font-size:15px;font-weight:600;text-decoration:none;">Acessar o portal</a>
    </div>

    <div style="background:#FDF3E0;border-radius:6px;padding:16px 20px;margin:0 0 8px;">
      <p style="margin:0;font-size:13px;color:#7a5c1e;line-height:1.6;"><strong>No primeiro acesso, você vai criar a sua própria senha.</strong> A senha acima serve só para entrar pela primeira vez.</p>
    </div>

    <hr style="border:none;border-top:1px solid #e8ecf1;margin:24px 0;">
    <p style="font-size:13px;color:#8a9ab0;margin-bottom:8px;">Se você não esperava este e-mail, por favor ignore.</p>
  </div>
  <div style="background:#f8f9fb;border-top:1px solid #e8ecf1;padding:20px 40px;text-align:center;">
    <p style="color:#8a9ab0;font-size:12px;margin:0;line-height:1.6;">Formação Teológica — Portal Acadêmico<br>Este é um e-mail automático, por favor não responda.</p>
  </div>
</div>
</div>`;

  await client.send({
    from: `Formação Teológica <${smtpUser}>`,
    to: email,
    subject: toAsciiSubject("Bem-vindo(a) a Formacao Teologica - seus dados de acesso"),
    html: cleanHtml(html),
  });
  await client.close();
}

// Aluno que já tem conta e volta numa turma nova (por exemplo, quem não concluiu e
// recomeça): não recebe senha nova, só o aviso de que já está na turma.
export async function sendReturningEmail(email: string, fullName: string, cohortNameRaw: string) {
  const cohortName = cohortNameRaw.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
  const smtpUser = Deno.env.get("SMTP_USER")!;
  const smtpPass = Deno.env.get("SMTP_PASS")!;
  const smtpHost = Deno.env.get("SMTP_HOST")!;
  const smtpPort = Number(Deno.env.get("SMTP_PORT") ?? "465");

  const client = new SMTPClient({
    connection: { hostname: smtpHost, port: smtpPort, tls: true,
      auth: { username: smtpUser, password: smtpPass } },
  });

  const html = `
<div style="font-family:Arial,Helvetica,sans-serif;background:#f0f4f8;padding:24px;">
<div style="background:#ffffff;border-radius:8px;max-width:520px;margin:0 auto;overflow:hidden;">
<div style="background:#1a2e52;padding:32px 40px 28px;text-align:center;">
  <h1 style="color:#ffffff;font-size:20px;font-weight:700;margin:0;letter-spacing:0.5px;">Formação Teológica</h1>
  <p style="color:#8fabd4;font-size:12px;margin:4px 0 0;letter-spacing:1px;text-transform:uppercase;">Portal Acadêmico</p>
</div>
  <div style="padding:36px 40px;">
    <h2 style="color:#1a2e52;font-size:22px;font-weight:700;margin:0 0 12px;">Você está na ${cohortName}</h2>
    <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 20px;">Olá, <strong style="color:#1a2e52;">${fullName || "aluno(a)"}</strong>!</p>
    <p style="color:#4a5568;font-size:15px;line-height:1.7;margin:0 0 20px;">Sua matrícula na <strong>${cohortName}</strong> da Formação Teológica está feita. Entre no portal com o mesmo e-mail e a senha que você já usa.</p>

    <div style="text-align:center;margin:28px 0;">
      <a href="${SITE_URL}/auth" style="display:inline-block;background:#1a2e52;color:#ffffff;padding:14px 36px;border-radius:6px;font-size:15px;font-weight:600;text-decoration:none;">Acessar o portal</a>
    </div>

    <div style="background:#FDF3E0;border-radius:6px;padding:16px 20px;margin:0 0 8px;">
      <p style="margin:0;font-size:13px;color:#7a5c1e;line-height:1.6;">Não lembra a senha? Na tela de entrada, use <strong>Esqueci minha senha</strong>.</p>
    </div>

    <hr style="border:none;border-top:1px solid #e8ecf1;margin:24px 0;">
    <p style="font-size:13px;color:#8a9ab0;margin-bottom:8px;">Se você não esperava este e-mail, por favor ignore.</p>
  </div>
  <div style="background:#f8f9fb;border-top:1px solid #e8ecf1;padding:20px 40px;text-align:center;">
    <p style="color:#8a9ab0;font-size:12px;margin:0;line-height:1.6;">Formação Teológica — Portal Acadêmico<br>Este é um e-mail automático, por favor não responda.</p>
  </div>
</div>
</div>`;

  await client.send({
    from: `Formação Teológica <${smtpUser}>`,
    to: email,
    subject: toAsciiSubject(`Voce esta na ${cohortNameRaw} - Formacao Teologica`),
    html: cleanHtml(html),
  });
  await client.close();
}
