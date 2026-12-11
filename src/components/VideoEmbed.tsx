import { Play } from "lucide-react";
import { embedUrl, hostLabel } from "@/lib/video";

export default function VideoBlock({ url, title }: { url: string; title: string }) {
  const src = embedUrl(url);
  if (!src) {
    // Link de outro site: não dá para embutir com segurança, então abre em outra aba.
    return (
      <div className="flex items-center gap-4 rounded-xl border border-border bg-card px-[18px] py-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-primary text-gold-light">
          <Play className="h-[18px] w-[18px]" fill="currentColor" />
        </span>
        <span className="flex min-w-0 flex-grow flex-col gap-[3px]">
          <span className="text-[15px] font-semibold">Vídeo da aula</span>
          <span className="truncate font-mono text-[11.5px] text-muted-foreground">{hostLabel(url)} · abre em outra aba</span>
        </span>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex h-10 shrink-0 items-center rounded-lg border border-input bg-card px-3.5 text-sm text-ink-2 transition-colors hover:bg-secondary"
        >
          Assistir ↗
        </a>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="aspect-video overflow-hidden rounded-xl border border-border bg-[#0F1A30]">
        <iframe
          key={src}
          src={src}
          title={`Vídeo: ${title}`}
          className="h-full w-full"
          loading="lazy"
          allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="self-end font-mono text-[11.5px] text-muted-foreground hover:text-primary"
      >
        Abrir no {hostLabel(url)} ↗
      </a>
    </div>
  );
}

