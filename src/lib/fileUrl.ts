import { supabase } from "@/integrations/supabase/client";

/**
 * Link de download de um arquivo do bucket course-files. O parâmetro ?download
 * faz o Supabase responder como anexo: sem ele, no app instalado (PWA) alguns
 * celulares abriam uma aba em branco em vez de baixar.
 */
export function fileDownloadUrl(path: string, fileName?: string) {
  const { data } = supabase.storage.from("course-files").getPublicUrl(path);
  return `${data.publicUrl}?${fileName ? `download=${encodeURIComponent(fileName)}` : "download"}`;
}

export function fileSizeLabel(bytes: number | null | undefined) {
  if (!bytes) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export const fileExt = (name: string) => (name.includes(".") ? name.split(".").pop()! : "arq").slice(0, 4).toUpperCase();
