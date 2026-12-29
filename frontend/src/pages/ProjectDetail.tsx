import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Download, Layers, Loader2, AlertCircle, RotateCcw } from "lucide-react";
import {
  api,
  formatTime,
  getProjectZipDownloadUrl,
  type ProjectDetail as ProjectDetailType,
} from "../api/client";
import { ClipCard } from "../components/ClipCard";
import { ProgressStepper } from "../components/ProgressStepper";

export function ProjectDetail() {
  const { projectId } = useParams<{ projectId: string }>();
  const [project, setProject] = useState<ProjectDetailType | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchSubmitting, setBatchSubmitting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [renderVersions, setRenderVersions] = useState<Record<string, string>>({});
  const prevRenderStatusRef = useRef<Record<string, string>>({});

  const loadProject = useCallback(async () => {
    if (!projectId) return;
    try {
      const data = await api.getProject(projectId);
      const nextVersions: Record<string, string> = {};
      for (const clip of data.clips) {
        const prevStatus = prevRenderStatusRef.current[clip.id];
        if (prevStatus === "rendering" && clip.render_status === "done") {
          nextVersions[clip.id] = String(Date.now());
        }
        prevRenderStatusRef.current[clip.id] = clip.render_status;
      }
      if (Object.keys(nextVersions).length > 0) {
        setRenderVersions((prev) => ({ ...prev, ...nextVersions }));
      }
      setProject(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load project.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    setLoading(true);
    void loadProject();
  }, [loadProject]);

  // Poll every 2 seconds while pipeline or any clip render is active; stop once settled.
  const isProcessing =
    project != null &&
    ((project.status !== "ready" && project.status !== "error") ||
      project.clips.some((c) => c.render_status === "rendering"));

  useEffect(() => {
    if (!isProcessing) return;
    const timer = window.setInterval(() => {
      void loadProject();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [isProcessing, loadProject]);

  function toggleSelect(clipId: string) {
    setSelectedIds((prev) =>
      prev.includes(clipId) ? prev.filter((id) => id !== clipId) : [...prev, clipId],
    );
  }

  function handleSelectAll() {
    if (!project) return;
    if (selectedIds.length === project.clips.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(project.clips.map((c) => c.id));
    }
  }

  async function handleRenderSingle(clipId: string) {
    setActionError(null);
    try {
      await api.renderClip(clipId);
      await loadProject();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to start render.");
    }
  }

  async function handleRenderSelected() {
    if (!projectId || selectedIds.length === 0) return;
    setActionError(null);
    setBatchSubmitting(true);
    try {
      await api.renderBatch(projectId, selectedIds);
      await loadProject();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to start batch render.");
    } finally {
      setBatchSubmitting(false);
    }
  }

  async function handleRetryPipeline() {
    if (!projectId) return;
    setActionError(null);
    setRetrying(true);
    try {
      await api.retryProject(projectId);
      await loadProject();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to retry pipeline.");
    } finally {
      setRetrying(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2.5 rounded-lg border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin text-violet-400" aria-hidden="true" />
        <span>Loading project details...</span>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="space-y-4">
        <Link
          to="/"
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-zinc-400 hover:text-zinc-100"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Projects</span>
        </Link>
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-5 text-sm text-red-300"
        >
          <span>{error || "Project not found."}</span>
          <button
            type="button"
            onClick={() => void loadProject()}
            className="min-h-[44px] rounded-md border border-red-400/40 px-3.5 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/20"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const allSelected = project.clips.length > 0 && selectedIds.length === project.clips.length;
  const renderedCount = project.clips.filter((c) => c.render_status === "done").length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-zinc-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>All Projects</span>
          </Link>
          <h1 className="truncate text-2xl font-bold tracking-tight text-zinc-50">
            {project.title || "Processing Video"}
          </h1>
          <p className="truncate text-xs text-zinc-400 tabular-nums">
            {project.duration ? `Source duration ${formatTime(project.duration)}` : project.youtube_url}
          </p>
        </div>

        {project.status === "error" && (
          <button
            type="button"
            disabled={retrying}
            onClick={() => void handleRetryPipeline()}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-md bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-50"
          >
            {retrying ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Resume Pipeline</span>
          </button>
        )}
      </div>

      <ProgressStepper
        status={project.status}
        progress={project.progress}
        errorMessage={project.error_message}
      />

      {actionError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
          <span>{actionError}</span>
        </div>
      )}

      {project.clips.length > 0 ? (
        <section aria-labelledby="curated-clips-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-3">
            <div className="flex items-center gap-3">
              <h2 id="curated-clips-heading" className="text-sm font-semibold text-zinc-100">
                Curated Clips ({project.clips.length})
              </h2>
              <button
                type="button"
                onClick={handleSelectAll}
                className="min-h-[36px] rounded-md border border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                {allSelected ? "Clear Selection" : "Select All"}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {renderedCount > 0 && (
                <a
                  href={getProjectZipDownloadUrl(project.id)}
                  download
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-semibold text-emerald-400 transition-colors hover:bg-emerald-500/20"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Download All ZIP ({renderedCount})</span>
                </a>
              )}

              <button
                type="button"
                disabled={selectedIds.length === 0 || batchSubmitting}
                onClick={() => void handleRenderSelected()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-40"
              >
                {batchSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Layers className="h-4 w-4" aria-hidden="true" />
                )}
                <span>Render All Selected ({selectedIds.length})</span>
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {project.clips.map((clip) => (
              <ClipCard
                key={clip.id}
                clip={clip}
                selected={selectedIds.includes(clip.id)}
                videoVersion={renderVersions[clip.id]}
                onToggleSelect={toggleSelect}
                onRender={(cid) => void handleRenderSingle(cid)}
              />
            ))}
          </div>
        </section>
      ) : project.status === "ready" ? (
        <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-900/50 p-8 text-center text-sm text-zinc-400">
          No clips were generated for this video. Try creating a new project with a wider duration
          range.
        </div>
      ) : null}
    </div>
  );
}
