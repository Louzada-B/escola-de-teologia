// Endereço do portal usado nos links dos e-mails e notificações. Configurável
// pelo secret SITE_URL (no staging, o endereço do preview), para um teste no
// staging não mandar o aluno para a produção.
export const SITE_URL = (Deno.env.get("SITE_URL") || "https://formacaoteologica.brasachurch.com").replace(/\/$/, "");
