import { Check, AlertCircle, Loader2 } from "lucide-react";
import type { ProjectStatus } from "../api/client";

interface ProgressStepperProps {
  status: ProjectStatus;
  progress: number;
  errorMessage: string | null;
}

const STEPS: { key: ProjectStatus; label: string }[] = [
  { key: "downloading", label: "Download" },
  { key: "transcribing", label: "Transcribe" },
  { key: "analyzing", label: "Curate Clips" },
  { key: "ready", label: "Ready" },
];

const STATUS_INDEX: Record<ProjectStatus, number> = {
  queued: -1,
  downloading: 0,
  transcribing: 1,
  analyzing: 2,
  ready: 3,
  error: -2,
};

export function ProgressStepper({ status, progress, errorMessage }: ProgressStepperProps) {
  const activeIndex = STATUS_INDEX[status];
  const clampedProgress = Math.max(0, Math.min(100, Math.round(progress)));

  if (status === "ready") {
    return (
      <section
        aria-label="Pipeline progress"
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-400"
      >
        <div className="flex items-center gap-2">
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Pipeline complete: downloaded, transcribed, and curated</span>
        </div>
        <span className="font-semibold tabular-nums">100%</span>
      </section>
    );
  }

  return (
    <section
      aria-label="Pipeline progress"
      className="rounded-lg border border-zinc-800 bg-zinc-900 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-zinc-100">
          {status === "error" ? (
            <>
              <AlertCircle className="h-4 w-4 text-red-400" aria-hidden="true" />
              <span className="text-red-400">Pipeline stopped with an error</span>
            </>
          ) : (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-violet-400" aria-hidden="true" />
              <span>
                {status === "queued" && "Queued for processing..."}
                {status === "downloading" && "Downloading source video via yt-dlp..."}
                {status === "transcribing" && "Transcribing audio with word timestamps..."}
                {status === "analyzing" && "Selecting viral moments with Gemini..."}
              </span>
            </>
          )}
        </div>
        <span className="text-xs font-semibold tabular-nums text-zinc-400">{clampedProgress}%</span>
      </div>

      <div
        className="mt-3 h-2 w-full overflow-hidden rounded-full bg-zinc-800"
        role="progressbar"
        aria-valuenow={clampedProgress}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full transition-[width] duration-300 ${
            status === "error" ? "bg-red-500" : "bg-violet-600"
          }`}
          style={{ width: `${clampedProgress}%` }}
        />
      </div>

      <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((step, idx) => {
          const isComplete = activeIndex > idx && activeIndex >= 0;
          const isCurrent = activeIndex === idx;

          return (
            <li
              key={step.key}
              className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium ${
                isComplete
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                  : isCurrent
                    ? "border-violet-500/40 bg-violet-500/10 text-violet-300"
                    : "border-zinc-800 bg-zinc-950/60 text-zinc-400"
              }`}
            >
              <span className="tabular-nums">{idx + 1}.</span>
              <span>{step.label}</span>
            </li>
          );
        })}
      </ol>

      {status === "error" && errorMessage && (
        <div
          role="alert"
          className="mt-4 rounded-md border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300"
        >
          {errorMessage}
        </div>
      )}
    </section>
  );
}
