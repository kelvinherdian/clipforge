import { Link } from "react-router-dom";
import { Download, Loader2, Play, SlidersHorizontal, AlertCircle, CheckCircle2 } from "lucide-react";
import {
  FRAMING_LABELS,
  PRESET_LABELS,
  formatTime,
  getClipDownloadUrl,
  getClipVideoUrl,
  type Clip,
} from "../api/client";
import { ViralityBadge } from "./ViralityBadge";

interface ClipCardProps {
  clip: Clip;
  selected: boolean;
  onToggleSelect: (clipId: string) => void;
  onRender: (clipId: string) => void;
}

export function ClipCard({ clip, selected, onToggleSelect, onRender }: ClipCardProps) {
  const duration = Math.max(0, clip.end_time - clip.start_time);
  const isRendering = clip.render_status === "rendering";
  const isRendered = clip.render_status === "done";
  const isError = clip.render_status === "error";

  return (
    <article
      className={`flex flex-col rounded-lg border bg-zinc-900 transition-colors ${
        selected ? "border-violet-500" : "border-zinc-800"
      }`}
    >
      <div className="flex items-start justify-between gap-3 border-b border-zinc-800 p-4">
        <label className="flex min-w-0 flex-1 items-start gap-2.5">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(clip.id)}
            aria-label={`Select clip ${clip.title}`}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-700 bg-zinc-950 accent-violet-600"
          />
          <span className="min-w-0 text-sm font-semibold leading-snug text-zinc-50">
            {clip.title}
          </span>
        </label>
        <div className="shrink-0">
          <ViralityBadge score={clip.virality_score} />
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400 tabular-nums">
          <span>
            {formatTime(clip.start_time)} - {formatTime(clip.end_time)} ({Math.round(duration)}s)
          </span>
          <span aria-hidden="true">/</span>
          <span>{FRAMING_LABELS[clip.framing_mode]}</span>
          <span aria-hidden="true">/</span>
          <span>{clip.subtitle_enabled ? PRESET_LABELS[clip.subtitle_preset] : "No Subtitles"}</span>
        </div>

        {clip.hook_reason && (
          <p className="text-sm leading-relaxed text-zinc-300">{clip.hook_reason}</p>
        )}

        {isRendered && (
          <div className="mx-auto w-full max-w-[240px] overflow-hidden rounded-md border border-zinc-800 bg-zinc-950">
            <video
              key={clip.output_path ?? clip.id}
              src={getClipVideoUrl(clip.id)}
              controls
              preload="metadata"
              width={1080}
              height={1920}
              className="aspect-[9/16] w-full bg-black object-contain"
            />
          </div>
        )}

        {isRendering && (
          <div className="flex items-center gap-2 rounded-md border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-xs text-violet-300">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            <span>Rendering 9:16 MP4 with FFmpeg...</span>
          </div>
        )}

        {isError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
            <span className="min-w-0 break-words">{clip.render_error || "Render failed."}</span>
          </div>
        )}

        {isRendered && (
          <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Rendered and ready to download</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800 p-3">
        <Link
          to={`/projects/${clip.project_id}/clips/${clip.id}`}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-100 transition-colors hover:border-zinc-600 hover:bg-zinc-800"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Edit Clip</span>
        </Link>

        <button
          type="button"
          disabled={isRendering}
          onClick={() => onRender(clip.id)}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-md bg-violet-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-50"
        >
          {isRendering ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{isRendered ? "Re-Render" : "Render Clip"}</span>
        </button>

        {isRendered && (
          <a
            href={getClipDownloadUrl(clip.id)}
            download
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-400 transition-colors hover:bg-emerald-500/20"
            aria-label={`Download ${clip.title} MP4`}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>MP4</span>
          </a>
        )}
      </div>
    </article>
  );
}
