import { useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Film,
  Loader2,
  Play,
  SlidersHorizontal,
} from "lucide-react";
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
  videoVersion?: string;
  onToggleSelect: (clipId: string) => void;
  onRender: (clipId: string) => void;
}

export function ClipCard({
  clip,
  selected,
  videoVersion,
  onToggleSelect,
  onRender,
}: ClipCardProps) {
  const [copied, setCopied] = useState(false);
  const duration = Math.max(0, clip.end_time - clip.start_time);
  const isRendering = clip.render_status === "rendering";
  const isRendered = clip.render_status === "done";
  const isError = clip.render_status === "error";
  const hashtags = clip.hashtags ?? [];
  const hasSocialCopy = Boolean((clip.social_caption || "").trim() || hashtags.length > 0);

  async function handleCopySocial() {
    const parts = [(clip.social_caption || "").trim(), hashtags.join(" ")].filter(Boolean);
    if (parts.length === 0) return;
    try {
      await navigator.clipboard.writeText(parts.join("\n\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API unavailable in non-secure context.
    }
  }

  return (
    <article
      className={`flex flex-col overflow-hidden rounded-lg border bg-zinc-900 transition-colors sm:flex-row ${
        selected ? "border-violet-500" : "border-zinc-800"
      }`}
    >
      <div className="flex shrink-0 items-center justify-center border-b border-zinc-800 bg-zinc-950 p-3 sm:w-[210px] sm:border-r sm:border-b-0">
        {isRendered ? (
          <div className="w-full max-w-[200px] overflow-hidden rounded-md border border-zinc-800 bg-black">
            <video
              key={`${clip.id}-${videoVersion ?? "0"}`}
              src={getClipVideoUrl(clip.id, videoVersion)}
              controls
              preload="metadata"
              width={1080}
              height={1920}
              className="aspect-[9/16] w-full bg-black object-contain"
            />
          </div>
        ) : (
          <div className="flex aspect-[9/16] w-full max-w-[200px] flex-col items-center justify-center gap-2.5 rounded-md border border-dashed border-zinc-800 bg-zinc-900/40 px-4 text-center">
            {isRendering ? (
              <>
                <Loader2 className="h-6 w-6 animate-spin text-violet-400" aria-hidden="true" />
                <p className="text-xs font-medium text-violet-300">Rendering 9:16...</p>
              </>
            ) : (
              <>
                <Film className="h-6 w-6 text-zinc-500" aria-hidden="true" />
                <p className="text-xs font-medium text-zinc-300">Not rendered yet</p>
                <p className="text-[11px] tabular-nums text-zinc-400">
                  9:16 {FRAMING_LABELS[clip.framing_mode]}
                </p>
              </>
            )}
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col justify-between">
        <div className="space-y-3 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <label className="flex min-w-0 flex-1 items-start gap-2.5">
              <input
                type="checkbox"
                checked={selected}
                onChange={() => onToggleSelect(clip.id)}
                aria-label={`Select clip ${clip.title}`}
                className="mt-1 h-4 w-4 shrink-0 rounded border-zinc-700 bg-zinc-950 accent-violet-600"
              />
              <span className="min-w-0 text-base font-semibold leading-snug text-zinc-50">
                {clip.title}
              </span>
            </label>
            <div className="shrink-0">
              <ViralityBadge score={clip.virality_score} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300 tabular-nums">
            <span className="rounded bg-zinc-950 px-2 py-1 border border-zinc-800">
              {formatTime(clip.start_time)} - {formatTime(clip.end_time)} ({Math.round(duration)}s)
            </span>
            <span className="rounded bg-zinc-950 px-2 py-1 border border-zinc-800">
              {FRAMING_LABELS[clip.framing_mode]}
            </span>
            <span className="rounded bg-zinc-950 px-2 py-1 border border-zinc-800">
              {clip.subtitle_enabled ? PRESET_LABELS[clip.subtitle_preset] : "No Subtitles"}
            </span>
            {Boolean(clip.jump_cut_enabled) && (
              <span className="rounded border border-violet-500/40 bg-violet-500/10 px-2 py-1 text-violet-300">
                Auto Jump-Cut
              </span>
            )}
          </div>

          {clip.hook_reason && (
            <p className="text-sm leading-relaxed text-zinc-300">{clip.hook_reason}</p>
          )}

          {clip.transcript_preview && (
            <div className="rounded-md border border-zinc-800/80 bg-zinc-950/70 px-3.5 py-2.5">
              <p className="text-[11px] font-medium text-zinc-400">Opening Transcript</p>
              <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-zinc-300">
                {clip.transcript_preview}
              </p>
            </div>
          )}

          {hasSocialCopy && (
            <div className="rounded-md border border-zinc-800/80 bg-zinc-950/70 px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-medium text-zinc-400">Social Caption &amp; Hashtags</p>
                <button
                  type="button"
                  onClick={() => void handleCopySocial()}
                  className="inline-flex min-h-[28px] items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                      <span className="text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              {clip.social_caption && (
                <p className="mt-1 text-xs leading-relaxed text-zinc-200">{clip.social_caption}</p>
              )}
              {hashtags.length > 0 && (
                <p className="mt-1 text-xs font-medium text-violet-400">{hashtags.join(" ")}</p>
              )}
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
              <span>Rendered 1080x1920 MP4 ready to download</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800 bg-zinc-950/40 px-4 py-3 sm:px-5">
          <Link
            to={`/projects/${clip.project_id}/clips/${clip.id}`}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-4 py-2 text-xs font-medium text-zinc-100 transition-colors hover:border-zinc-600 hover:bg-zinc-800"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Edit Clip</span>
          </Link>

          <button
            type="button"
            disabled={isRendering}
            onClick={() => onRender(clip.id)}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-50"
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
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-400 transition-colors hover:bg-emerald-500/20"
              aria-label={`Download ${clip.title} MP4`}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download MP4</span>
            </a>
          )}
        </div>
      </div>
    </article>
  );
}
