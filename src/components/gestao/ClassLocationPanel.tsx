import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, MapPin, Search } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import SidePanel from "@/components/layout/SidePanel";

/**
 * Local da aula para o registro de presença com GPS (attendance_settings).
 * Só faz diferença nas turmas com "GPS obrigatório". Mesma lógica da tela antiga.
 */

const field =
  "h-11 w-full rounded-lg border border-input bg-card px-3 text-[14.5px] text-foreground placeholder:text-ink-4 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15";

export default function ClassLocationPanel({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { user } = useAuth();
  const [id, setId] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [radius, setRadius] = useState("200");
  const [geocoding, setGeocoding] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    void supabase
      .from("attendance_settings")
      .select("id, latitude, longitude, radius_meters")
      .limit(1)
      .maybeSingle()
      .then(async ({ data }) => {
        if (!data) return;
        setId(data.id);
        setLat(String(data.latitude));
        setLng(String(data.longitude));
        setRadius(String(data.radius_meters));
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${data.latitude}&lon=${data.longitude}&format=json`);
          const g = await r.json();
          if (g.display_name) setAddress(g.display_name);
        } catch {
          /* sem endereço, segue com as coordenadas */
        }
      });
  }, [open]);

  async function geocode() {
    if (!address.trim()) return toast.error("Digite um endereço.");
    setGeocoding(true);
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(address)}&format=json&limit=1`);
      const g = await r.json();
      if (g.length) {
        setLat(g[0].lat);
        setLng(g[0].lon);
        setAddress(g[0].display_name);
      } else toast.error("Endereço não encontrado.");
    } catch {
      toast.error("Não foi possível buscar o endereço.");
    }
    setGeocoding(false);
  }

  function useMine() {
    if (!navigator.geolocation) return toast.error("Este navegador não informa a localização.");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setLat(String(pos.coords.latitude));
        setLng(String(pos.coords.longitude));
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${pos.coords.latitude}&lon=${pos.coords.longitude}&format=json`);
          const g = await r.json();
          if (g.display_name) setAddress(g.display_name);
        } catch {
          /* ignora */
        }
      },
      () => toast.error("Não foi possível obter a sua localização."),
      { enableHighAccuracy: true },
    );
  }

  async function save() {
    const la = Number.parseFloat(lat);
    const lo = Number.parseFloat(lng);
    const ra = Number.parseInt(radius);
    if (Number.isNaN(la) || Number.isNaN(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) return toast.error("Coordenadas inválidas.");
    if (Number.isNaN(ra) || ra < 10 || ra > 5000) return toast.error("O raio precisa ficar entre 10 e 5000 metros.");
    if (!user) return;
    setSaving(true);
    const row = { latitude: la, longitude: lo, radius_meters: ra, updated_by: user.id };
    const { data, error } = id
      ? await supabase.from("attendance_settings").update({ ...row, updated_at: new Date().toISOString() }).eq("id", id).select("id").single()
      : await supabase.from("attendance_settings").insert(row).select("id").single();
    setSaving(false);
    if (error) return toast.error("Não foi possível salvar", { description: error.message });
    if (data) setId(data.id);
    toast.success("Local da aula salvo");
    onOpenChange(false);
  }

  const la = Number.parseFloat(lat);
  const lo = Number.parseFloat(lng);
  const hasPoint = !Number.isNaN(la) && !Number.isNaN(lo);

  return (
    <SidePanel
      open={open}
      onOpenChange={onOpenChange}
      width={520}
      label="Local da aula"
      footer={
        <div className="flex items-center justify-between gap-3">
          <button type="button" onClick={useMine} className="flex h-10 items-center gap-2 rounded-lg border border-input bg-card px-3.5 text-[13.5px] text-ink-2 hover:bg-secondary">
            <MapPin className="h-4 w-4" />
            Usar minha localização
          </button>
          <button type="button" onClick={() => void save()} disabled={saving} className="flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-[13.5px] font-medium text-primary-foreground disabled:opacity-70">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Salvar
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4 px-5 pb-6 sm:px-8">
        <p className="m-0 text-[13.5px] leading-normal text-ink-3">
          Nas turmas com GPS obrigatório, o aluno só registra a presença se estiver dentro deste raio.
        </p>
        <label className="flex flex-col gap-1.5 text-[13px] font-medium">
          Endereço
          <span className="flex gap-2">
            <input value={address} onChange={(e) => setAddress(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void geocode()} placeholder="Ex.: Rua das Flores, 123 - Porto Alegre" className={field} />
            <button type="button" onClick={() => void geocode()} disabled={geocoding} aria-label="Buscar endereço" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-input bg-card hover:bg-secondary">
              {geocoding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            </button>
          </span>
        </label>
        <div className="grid grid-cols-3 gap-3">
          <label className="flex flex-col gap-1.5 text-[12.5px] text-ink-3">
            Latitude
            <input value={lat} onChange={(e) => setLat(e.target.value)} className={field} />
          </label>
          <label className="flex flex-col gap-1.5 text-[12.5px] text-ink-3">
            Longitude
            <input value={lng} onChange={(e) => setLng(e.target.value)} className={field} />
          </label>
          <label className="flex flex-col gap-1.5 text-[12.5px] text-ink-3">
            Raio (metros)
            <input type="number" min={10} max={5000} value={radius} onChange={(e) => setRadius(e.target.value)} className={field} />
          </label>
        </div>
        {hasPoint && (
          <iframe
            title="Mapa do local da aula"
            className="h-[260px] w-full rounded-[10px] border border-border"
            loading="lazy"
            src={`https://www.openstreetmap.org/export/embed.html?bbox=${lo - 0.005}%2C${la - 0.003}%2C${lo + 0.005}%2C${la + 0.003}&layer=mapnik&marker=${la}%2C${lo}`}
          />
        )}
      </div>
    </SidePanel>
  );
}
