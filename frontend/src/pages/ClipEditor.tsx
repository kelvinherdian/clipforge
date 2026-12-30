import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  Play,
  RotateCcw,
  Save,
} from "lucide-react";
import {
  FRAMING_LABELS,
  HIGHLIGHT_COLOR_SWATCHES,
  PRESET_LABELS,
  SUBTITLE_FONT_OPTIONS,
  api,
  formatTime,
  getClipDownloadUrl,
  getClipVideoUrl,
  getSourceVideoUrl,
  type ClipDetail,
  type FramingMode,
  type SubtitlePosition,
  type SubtitlePreset,
  type WordItem,
} from "../api/client";
import { ViralityBadge } from "../components/ViralityBadge";

export function ClipEditor() {
  const { projectId, clipId } = useParams<{ projectId: string; clipId: string }>();

  const [clip, setClip] = useState<ClipDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [startTime, setStartTime] = useState(0);
  const [endTime, setEndTime] = useState(30);
  const [framingMode, setFramingMode] = useState<FramingMode>("auto_track");
  const [subtitleEnabled, setSubtitleEnabled] = useState(true);
  const [subtitlePreset, setSubtitlePreset] = useState<SubtitlePreset>("hormozi_bold");
  const [subtitlePosition, setSubtitlePosition] = useState<SubtitlePosition>("bottom");
  const [subtitleFontSize, setSubtitleFontSize] = useState(64);
  const [subtitleFont, setSubtitleFont] = useState("");
  const [subtitleHighlightColor, setSubtitleHighlightColor] = useState("");
  const [jumpCutEnabled, setJumpCutEnabled] = useState(false);
  const [socialCaption, setSocialCaption] = useState("");
  const [hashtagsText, setHashtagsText] = useState("");
  const [copiedSocial, setCopiedSocial] = useState(false);
  const [words, setWords] = useState<WordItem[]>([]);
  const [wordsDirty, setWordsDirty] = useState(false);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [currentPlaybackTime, setCurrentPlaybackTime] = useState(0);
  const [videoVersion, setVideoVersion] = useState<string>("0");

  const videoRef = useRef<HTMLVideoElement | null>(null);

  const hydrateFromClip = useCallback((data: ClipDetail, resetForm: boolean) => {
    setClip(data);
    if (resetForm) {
      setTitle(data.title);
      setStartTime(data.start_time);
      setEndTime(data.end_time);
      setFramingMode(data.framing_mode);
      setSubtitleEnabled(Boolean(data.subtitle_enabled));
      setSubtitlePreset(data.subtitle_preset);
      setSubtitlePosition(data.subtitle_position);
      setSubtitleFontSize(data.subtitle_font_size);
      setSubtitleFont(data.subtitle_font || "");
      setSubtitleHighlightColor(data.subtitle_highlight_color || "");
      setJumpCutEnabled(Boolean(data.jump_cut_enabled));
      setSocialCaption(data.social_caption || "");
      setHashtagsText((data.hashtags || []).join(" "));
      setWords(data.words || []);
      setWordsDirty(false);
    }
  }, []);

  const fetchClip = useCallback(
    async (resetForm = false) => {
      if (!clipId) return;
      try {
        const data = await api.getClip(clipId);
        hydrateFromClip(data, resetForm);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load clip.");
      } finally {
        setLoading(false);
      }
    },
    [clipId, hydrateFromClip],
  );

  useEffect(() => {
    setLoading(true);
    void fetchClip(true);
  }, [fetchClip]);

  const isRendering = clip?.render_status === "rendering";

  useEffect(() => {
    if (!isRendering) return;
    const timer = window.setInterval(async () => {
      if (!clipId) return;
      try {
        const updated = await api.getClip(clipId);
        setClip(updated);
        if (updated.render_status === "done") {
          setVideoVersion(String(Date.now()));
          setFeedback("Render complete. Preview updated.");
        }
      } catch {
        // Keep polling on transient network errors.
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [isRendering, clipId]);

  function handleWordChange(index: number, newText: string) {
    setWordsDirty(true);
    setWords((prev) => prev.map((item, idx) => (idx === index ? { ...item, word: newText } : item)));
  }

  async function handleResetWords() {
    if (!clipId) return;
    setActionError(null);
    setFeedback(null);
    setSaving(true);
    try {
      await api.updateClip(clipId, { reset_custom_words: true });
      await fetchClip(true);
      setFeedback("Transcript words restored to original Whisper output.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to reset transcript words.");
    } finally {
      setSaving(false);
    }
  }

  async function saveSettings(): Promise<boolean> {
    if (!clipId) return false;
    setActionError(null);
    setFeedback(null);

    if (endTime <= startTime + 1) {
      setActionError("End time must be at least 1 second after start time.");
      return false;
    }

    setSaving(true);
    try {
      const cleanedWords = words
        .map((w) => ({ ...w, word: w.word.trim() }))
        .filter((w) => w.word.length > 0);

      const parsedTags = hashtagsText
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean);

      await api.updateClip(clipId, {
        title: title.trim() || "Untitled Clip",
        start_time: Number(startTime.toFixed(2)),
        end_time: Number(endTime.toFixed(2)),
        framing_mode: framingMode,
        subtitle_enabled: subtitleEnabled,
        subtitle_preset: subtitlePreset,
        subtitle_position: subtitlePosition,
        subtitle_font_size: subtitleFontSize,
        subtitle_font: subtitleFont,
        subtitle_highlight_color: subtitleHighlightColor,
        jump_cut_enabled: jumpCutEnabled,
        social_caption: socialCaption.trim(),
        hashtags: parsedTags,
        ...(wordsDirty ? { custom_words: cleanedWords } : {}),
      });
      await fetchClip(true);
      setFeedback("Changes saved.");
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to save changes.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAndRender() {
    if (!clipId) return;
    const ok = await saveSettings();
    if (!ok) return;
    setActionError(null);
    setFeedback("Rendering updated clip...");
    try {
      await api.renderClip(clipId);
      await fetchClip(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to start re-render.");
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin text-violet-400" aria-hidden="true" />
        <span>Loading clip editor...</span>
      </div>
    );
  }

  if (error || !clip) {
    return (
      <div className="space-y-4">
        <Link
          to={projectId ? `/projects/${projectId}` : "/"}
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-zinc-400 hover:text-zinc-100"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Project</span>
        </Link>
        <div
          role="alert"
          className="rounded-lg border border-red-500/30 bg-red-500/10 p-5 text-sm text-red-300"
        >
          {error || "Clip not found."}
        </div>
      </div>
    );
  }

  const maxVideoTime = Math.max(clip.project_duration ?? 0, endTime + 10, 60);
  const isRendered = clip.render_status === "done";
  const previewSrc = isRendered
    ? getClipVideoUrl(clip.id, videoVersion)
    : getSourceVideoUrl(clip.project_id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <Link
            to={`/projects/${clip.project_id}`}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to {clip.project_title || "Project"}</span>
          </Link>
          <h1 className="truncate text-2xl font-bold tracking-tight text-zinc-50">Clip Editor</h1>
        </div>

        <ViralityBadge score={clip.virality_score} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_1fr]">
        <aside className="space-y-4">
          <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-4">
            <div className="mb-3 flex items-center justify-between text-xs text-zinc-400">
              <span className="font-medium text-zinc-200">
                {isRendered ? "Rendered 9:16 Preview" : "Source Video Preview"}
              </span>
              <span className="tabular-nums">{formatTime(currentPlaybackTime, true)}</span>
            </div>

            <div className="overflow-hidden rounded-md border border-zinc-800 bg-black">
              <video
                ref={videoRef}
                key={`${isRendered ? "rendered" : "source"}-${videoVersion}`}
                src={previewSrc}
                controls
                preload="metadata"
                width={1080}
                height={1920}
                onLoadedMetadata={(e) => {
                  if (!isRendered) {
                    e.currentTarget.currentTime = startTime;
                  }
                }}
                onTimeUpdate={(e) => {
                  const t = e.currentTarget.currentTime;
                  setCurrentPlaybackTime(t);
                  if (!isRendered && t >= endTime) {
                    e.currentTarget.pause();
                  }
                }}
                className="aspect-[9/16] w-full bg-black object-contain"
              />
            </div>

            {!isRendered && (
              <div className="mt-3 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    const el = videoRef.current;
                    if (!el) return;
                    el.currentTime = startTime;
                    void el.play();
                  }}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-zinc-100 hover:border-zinc-600 hover:bg-zinc-800"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    Play Segment ({formatTime(startTime, true)} - {formatTime(endTime, true)})
                  </span>
                </button>
                <p className="text-xs text-zinc-400">
                  Previewing source video. Click Save &amp; Re-Render to generate the 9:16 crop and
                  burned-in karaoke captions.
                </p>
              </div>
            )}

            {isRendering && (
              <div className="mt-3 flex items-center gap-2 rounded-md border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-xs text-violet-300">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                <span>Rendering 9:16 MP4...</span>
              </div>
            )}

            {clip.render_status === "error" && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                <span className="min-w-0 break-words">{clip.render_error || "Render failed."}</span>
              </div>
            )}

            {isRendered && (
              <a
                href={getClipDownloadUrl(clip.id)}
                download
                className="mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-400 transition-colors hover:bg-emerald-500/20"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Download MP4</span>
              </a>
            )}
          </div>
        </aside>

        <section className="space-y-6 rounded-lg border border-zinc-800 bg-zinc-900 p-5">
          <div>
            <label htmlFor="clip-title" className="block text-xs font-medium text-zinc-400">
              Clip Title
            </label>
            <input
              id="clip-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1.5 min-h-[44px] w-full rounded-md border border-zinc-700 bg-zinc-950 px-3.5 py-2 text-base text-zinc-50 sm:text-sm"
            />
          </div>

          <div className="space-y-4 border-t border-zinc-800 pt-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-100">Trim Timestamps</h2>
              <span className="text-xs font-medium tabular-nums text-zinc-400">
                Clip length: {Math.max(0, endTime - startTime).toFixed(1)}s
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="start-time-num" className="text-xs font-medium text-zinc-400">
                    Start Time (sec)
                  </label>
                  <span className="text-xs tabular-nums text-zinc-300">
                    {formatTime(startTime, true)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={maxVideoTime}
                  step={0.1}
                  value={startTime}
                  aria-label="Start time slider"
                  onChange={(e) => setStartTime(Number(e.target.value))}
                  className="w-full accent-violet-600"
                />
                <input
                  id="start-time-num"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={maxVideoTime}
                  step={0.1}
                  value={startTime}
                  onChange={(e) => setStartTime(Number(e.target.value))}
                  className="min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base tabular-nums text-zinc-100 sm:text-sm"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="end-time-num" className="text-xs font-medium text-zinc-400">
                    End Time (sec)
                  </label>
                  <span className="text-xs tabular-nums text-zinc-300">
                    {formatTime(endTime, true)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={maxVideoTime}
                  step={0.1}
                  value={endTime}
                  aria-label="End time slider"
                  onChange={(e) => setEndTime(Number(e.target.value))}
                  className="w-full accent-violet-600"
                />
                <input
                  id="end-time-num"
                  type="number"
                  inputMode="decimal"
                  min={1}
                  max={maxVideoTime}
                  step={0.1}
                  value={endTime}
                  onChange={(e) => setEndTime(Number(e.target.value))}
                  className="min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base tabular-nums text-zinc-100 sm:text-sm"
                />
              </div>
            </div>
          </div>

          <div className="space-y-4 border-t border-zinc-800 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-100">9:16 Framing &amp; Pacing</h2>
              <label className="inline-flex min-h-[44px] items-center gap-2 text-xs font-medium text-zinc-200">
                <input
                  type="checkbox"
                  checked={jumpCutEnabled}
                  onChange={(e) => setJumpCutEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-700 bg-zinc-950 accent-violet-600"
                />
                <span>Auto Jump-Cut (remove silences &gt; 0.65s)</span>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {(Object.entries(FRAMING_LABELS) as [FramingMode, string][]).map(([mode, label]) => {
                const active = framingMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFramingMode(mode)}
                    className={`min-h-[44px] rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                      active
                        ? "border-violet-500 bg-violet-600/15 text-violet-300"
                        : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-4 border-t border-zinc-800 pt-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-zinc-100">Karaoke Subtitles (.ass)</h2>
              <label className="inline-flex min-h-[44px] items-center gap-2 text-xs font-medium text-zinc-200">
                <input
                  type="checkbox"
                  checked={subtitleEnabled}
                  onChange={(e) => setSubtitleEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-zinc-700 bg-zinc-950 accent-violet-600"
                />
                <span>Burn Subtitles</span>
              </label>
            </div>

            {subtitleEnabled && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="subtitle-preset" className="block text-xs font-medium text-zinc-400">
                    Style Preset
                  </label>
                  <select
                    id="subtitle-preset"
                    value={subtitlePreset}
                    onChange={(e) => setSubtitlePreset(e.target.value as SubtitlePreset)}
                    className="mt-1.5 min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base text-zinc-100 sm:text-sm"
                  >
                    {Object.entries(PRESET_LABELS).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="subtitle-position"
                    className="block text-xs font-medium text-zinc-400"
                  >
                    Vertical Position
                  </label>
                  <select
                    id="subtitle-position"
                    value={subtitlePosition}
                    onChange={(e) => setSubtitlePosition(e.target.value as SubtitlePosition)}
                    className="mt-1.5 min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base text-zinc-100 sm:text-sm"
                  >
                    <option value="bottom">Bottom Third</option>
                    <option value="center">Center</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="subtitle-font-size"
                      className="text-xs font-medium text-zinc-400"
                    >
                      Font Size
                    </label>
                    <span className="text-xs tabular-nums text-zinc-300">{subtitleFontSize}px</span>
                  </div>
                  <input
                    id="subtitle-font-size"
                    type="range"
                    min={36}
                    max={96}
                    step={2}
                    value={subtitleFontSize}
                    onChange={(e) => setSubtitleFontSize(Number(e.target.value))}
                    className="mt-3 w-full accent-violet-600"
                  />
                </div>

                <div>
                  <label htmlFor="subtitle-font" className="block text-xs font-medium text-zinc-400">
                    Font Family
                  </label>
                  <select
                    id="subtitle-font"
                    value={subtitleFont}
                    onChange={(e) => setSubtitleFont(e.target.value)}
                    className="mt-1.5 min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base text-zinc-100 sm:text-sm"
                  >
                    {SUBTITLE_FONT_OPTIONS.map((opt) => (
                      <option key={opt.label} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="subtitle-color"
                      className="text-xs font-medium text-zinc-400"
                    >
                      Active Word Highlight Color
                    </label>
                    {subtitleHighlightColor && (
                      <button
                        type="button"
                        onClick={() => setSubtitleHighlightColor("")}
                        className="text-xs font-medium text-zinc-400 hover:text-zinc-200"
                      >
                        Reset to Preset
                      </button>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <input
                      id="subtitle-color"
                      type="color"
                      value={subtitleHighlightColor || "#FFFF00"}
                      onChange={(e) => setSubtitleHighlightColor(e.target.value.toUpperCase())}
                      aria-label="Custom subtitle highlight color"
                      className="h-10 w-12 rounded border border-zinc-700 bg-zinc-950 p-1"
                    />
                    {HIGHLIGHT_COLOR_SWATCHES.map((swatch) => {
                      const active = subtitleHighlightColor.toUpperCase() === swatch.hex;
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          onClick={() => setSubtitleHighlightColor(swatch.hex)}
                          aria-label={`Set highlight color to ${swatch.label}`}
                          aria-pressed={active}
                          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs ${
                            active
                              ? "border-violet-500 bg-violet-600/15 text-zinc-100"
                              : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700"
                          }`}
                        >
                          <span
                            className="h-3 w-3 rounded-full border border-zinc-700"
                            style={{ backgroundColor: swatch.hex }}
                            aria-hidden="true"
                          />
                          <span>{swatch.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3 border-t border-zinc-800 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-100">
                Social Caption &amp; Hashtags
              </h2>
              <button
                type="button"
                onClick={async () => {
                  const text = [socialCaption.trim(), hashtagsText.trim()].filter(Boolean).join("\n\n");
                  if (!text) return;
                  try {
                    await navigator.clipboard.writeText(text);
                    setCopiedSocial(true);
                    window.setTimeout(() => setCopiedSocial(false), 2000);
                  } catch {
                    // Clipboard unavailable.
                  }
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                {copiedSocial ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy Caption &amp; Tags</span>
                  </>
                )}
              </button>
            </div>

            <div>
              <label htmlFor="social-caption" className="block text-xs font-medium text-zinc-400">
                Caption (TikTok / Reels / Shorts)
              </label>
              <textarea
                id="social-caption"
                rows={2}
                maxLength={600}
                value={socialCaption}
                onChange={(e) => setSocialCaption(e.target.value)}
                placeholder="Write or refine your social media caption..."
                className="mt-1.5 w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base text-zinc-100 placeholder:text-zinc-500 sm:text-sm"
              />
            </div>

            <div>
              <label htmlFor="social-hashtags" className="block text-xs font-medium text-zinc-400">
                Hashtags (space or comma separated)
              </label>
              <input
                id="social-hashtags"
                type="text"
                value={hashtagsText}
                onChange={(e) => setHashtagsText(e.target.value)}
                placeholder="#shorts #ai #productivity"
                className="mt-1.5 min-h-[44px] w-full rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-base text-violet-300 placeholder:text-zinc-500 sm:text-sm"
              />
            </div>
          </div>

          <div className="space-y-3 border-t border-zinc-800 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-zinc-100">
                Editable Transcript ({words.length} words)
              </h2>
              <div className="flex items-center gap-3">
                <span className="text-xs text-zinc-400">Edit any word directly to fix typos</span>
                {(clip.custom_words_json || wordsDirty) && (
                  <button
                    type="button"
                    disabled={saving || isRendering}
                    onClick={() => void handleResetWords()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset Words</span>
                  </button>
                )}
              </div>
            </div>

            {words.length === 0 ? (
              <p className="rounded-md border border-zinc-800 bg-zinc-950 p-4 text-xs text-zinc-400">
                No transcript words found in this timestamp range.
              </p>
            ) : (
              <div className="flex max-h-60 flex-wrap gap-1.5 overflow-y-auto rounded-md border border-zinc-800 bg-zinc-950 p-3">
                {words.map((item, idx) => (
                  <input
                    key={`${item.start}-${idx}`}
                    type="text"
                    value={item.word}
                    aria-label={`Word ${idx + 1} at ${formatTime(item.start, true)}`}
                    onChange={(e) => handleWordChange(idx, e.target.value)}
                    style={{ width: `${Math.max(4, item.word.length + 2)}ch` }}
                    className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-base text-zinc-100 focus:border-violet-500 focus:outline-none sm:text-sm"
                  />
                ))}
              </div>
            )}
          </div>

          {actionError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <span>{actionError}</span>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-sm text-emerald-300"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              <span>{feedback}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-zinc-800 pt-5">
            <button
              type="button"
              disabled={saving || isRendering}
              onClick={() => void saveSettings()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-zinc-700 bg-zinc-950 px-4 py-2 text-sm font-medium text-zinc-100 hover:border-zinc-600 hover:bg-zinc-800 disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>Save Changes</span>
            </button>

            <button
              type="button"
              disabled={saving || isRendering}
              onClick={() => void handleSaveAndRender()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md bg-violet-600 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-50"
            >
              {isRendering || saving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{isRendering ? "Rendering..." : "Save & Re-Render"}</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
