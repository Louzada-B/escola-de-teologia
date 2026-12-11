/**
 * Guarda em memória (só nesta aba, nunca no navegador) a senha provisória que o
 * aluno acabou de digitar no login, para a tela "Crie sua senha" avisar se ele
 * repetir a mesma. Se a página for recarregada, o próprio Supabase recusa a
 * senha igual à atual.
 */
let lastTempPassword: string | null = null;

export const isTempPasswordFormat = (pw: string) => /^\d{6}$/.test(pw);

export function rememberTempPassword(pw: string) {
  lastTempPassword = isTempPasswordFormat(pw) ? pw : null;
}

export function getTempPassword(): string | null {
  return lastTempPassword;
}

export function forgetTempPassword() {
  lastTempPassword = null;
}
