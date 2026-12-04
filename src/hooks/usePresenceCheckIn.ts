import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCohort } from "@/contexts/CohortContext";
import { flushAttemptQueue, logAttendanceAttempt, friendlyError, newAttemptId } from "@/lib/attemptLog";

/**
 * Registro de presença do aluno. Saiu da antiga tela "Presença" (que não existe
 * mais no redesign) para o Painel. As regras continuam as mesmas:
 * - janela: 30 min antes do início até 2 h depois do fim (sem horário: o dia todo);
 * - GPS só quando a turma exige (cohorts.gps_obrigatorio), dentro do raio de attendance_settings;
 * - cada tentativa é registrada em attempt log para diagnóstico.
 */

export type PresenceLesson = {
  id: string;
  title: string;
  start_time: string | null;
  end_time: string | null;
};

export type PresenceState = "idle" | "verifying" | "done";

const OPEN_BEFORE_MIN = 30;
const CLOSE_AFTER_MIN = 120;

const toMins = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

/** Minutos do dia em que a janela de presença abre e fecha, ou null quando a aula não tem horário. */
export function presenceWindow(lesson: Pick<PresenceLesson, "start_time" | "end_time">) {
  if (!lesson.start_time || !lesson.end_time) return null;
  return { open: toMins(lesson.start_time) - OPEN_BEFORE_MIN, close: toMins(lesson.end_time) + CLOSE_AFTER_MIN };
}

export function isPresenceOpen(lesson: Pick<PresenceLesson, "start_time" | "end_time">, now = new Date()) {
  const w = presenceWindow(lesson);
  if (!w) return true;
  const n = now.getHours() * 60 + now.getMinutes();
  return n >= w.open && n <= w.close;
}

function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 10000 }),
  );
}

export type CheckInResult = { ok: true; at: Date } | { ok: false; message: string };

export function usePresenceCheckIn() {
  const { user } = useAuth();
  const { selectedCohort } = useCohort();
  const [busy, setBusy] = useState(false);
  const attemptId = useRef("");

  // Reenvia tentativas que ficaram na fila sem internet (fazia isso a antiga tela Presença).
  useEffect(() => {
    if (user) void flushAttemptQueue(user.id);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const log = (
    lessonId: string,
    outcome: string,
    extra: { error_message?: string; distance_meters?: number; accuracy_meters?: number } = {},
  ) =>
    logAttendanceAttempt({
      userId: user?.id,
      lessonId,
      cohortId: selectedCohort?.id,
      attemptId: attemptId.current,
      outcome,
      errorMessage: extra.error_message,
      distanceMeters: extra.distance_meters,
      accuracyMeters: extra.accuracy_meters,
    });

  async function insert(lessonId: string, latitude: number, longitude: number, accuracy?: number): Promise<CheckInResult> {
    const { error } = await supabase
      .from("attendance_records")
      .insert({ user_id: user!.id, lesson_id: lessonId, latitude, longitude });
    if (!error) {
      log(lessonId, "success", accuracy != null ? { accuracy_meters: Math.round(accuracy) } : {});
      return { ok: true, at: new Date() };
    }
    if (error.code === "23505") {
      log(lessonId, "duplicate");
      return { ok: true, at: new Date() };
    }
    log(lessonId, "server_error", { error_message: `${error.code ?? ""} ${error.message}`.slice(0, 300) });
    return { ok: false, message: friendlyError(error) };
  }

  async function checkIn(lesson: PresenceLesson): Promise<CheckInResult> {
    if (!user || busy) return { ok: false, message: "Aguarde um instante e tente de novo." };
    attemptId.current = newAttemptId();
    log(lesson.id, "started");

    if (!isPresenceOpen(lesson)) {
      log(lesson.id, "outside_window");
      const st = lesson.start_time?.slice(0, 5);
      const et = lesson.end_time?.slice(0, 5);
      return {
        ok: false,
        message:
          st && et
            ? `Fora do horário: a presença abre às ${st} (30 min antes) e fecha 2 h depois das ${et}. Confira se a data e a hora do celular estão certas.`
            : "O registro de presença não está disponível agora.",
      };
    }

    setBusy(true);
    try {
      if (selectedCohort?.gps_obrigatorio !== true) return await insert(lesson.id, 0, 0);

      const { data: settings } = await supabase.from("attendance_settings").select("*").limit(1).maybeSingle();
      if (!settings) {
        log(lesson.id, "no_settings");
        return { ok: false, message: "O local da aula ainda não foi configurado pela coordenação." };
      }
      if (!navigator.geolocation) {
        log(lesson.id, "gps_unsupported");
        return { ok: false, message: "Este navegador não informa a localização. Tente pelo navegador do celular." };
      }

      let pos: GeolocationPosition;
      try {
        pos = await getPosition();
      } catch (err) {
        const e = err as GeolocationPositionError;
        log(lesson.id, e.code === 1 ? "gps_denied" : e.code === 2 ? "gps_unavailable" : "gps_timeout", {
          error_message: (e.message || "").slice(0, 300),
        });
        return {
          ok: false,
          message:
            e.code === 1
              ? "Permissão de localização negada. Libere a localização para este site nas configurações do navegador e tente de novo."
              : "Não foi possível obter a sua localização. Ative o GPS do celular e tente de novo.",
        };
      }

      const { latitude, longitude, accuracy } = pos.coords;
      const dist = distanceMeters(latitude, longitude, settings.latitude, settings.longitude);
      if (dist > settings.radius_meters) {
        log(lesson.id, "out_of_radius", { distance_meters: Math.round(dist), accuracy_meters: Math.round(accuracy) });
        return {
          ok: false,
          message: `Você está a ${Math.round(dist)} m do local da aula (máximo ${settings.radius_meters} m). Chegue mais perto e tente de novo.`,
        };
      }
      return await insert(lesson.id, latitude, longitude, accuracy);
    } finally {
      setBusy(false);
    }
  }

  return { checkIn, busy };
}
