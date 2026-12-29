import { useEffect, useState } from "react";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { api, type HealthResponse } from "./api/client";
import { Home } from "./pages/Home";
import { ProjectDetail } from "./pages/ProjectDetail";
import { ClipEditor } from "./pages/ClipEditor";

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState(false);

  useEffect(() => {
    api
      .getHealth()
      .then((res) => {
        setHealth(res);
        setHealthError(false);
      })
      .catch(() => {
        setHealthError(true);
      });
  }, []);

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-zinc-950 text-zinc-50">
        <header className="border-b border-zinc-800 bg-zinc-950">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
            <nav aria-label="Primary navigation" className="flex items-center gap-6">
              <Link
                to="/"
                className="text-base font-bold tracking-tight text-zinc-50 hover:text-violet-400"
              >
                ClipForge
              </Link>
              <Link
                to="/"
                className="text-sm font-medium text-zinc-400 transition-colors hover:text-zinc-100"
              >
                Projects
              </Link>
            </nav>

            <div className="flex items-center gap-2 text-xs">
              {health?.video_encoder && (
                <span className="hidden rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-medium text-zinc-300 sm:inline-flex">
                  {health.video_encoder === "h264_nvenc" ? "NVENC GPU" : "CPU x264"}
                </span>
              )}
              {healthError ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-1 font-medium text-red-400">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Backend Offline</span>
                </span>
              ) : health ? (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
                    health.api_key_configured && health.ffmpeg_available
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-400"
                  }`}
                >
                  {health.api_key_configured && health.ffmpeg_available ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>System Ready</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Setup Required</span>
                    </>
                  )}
                </span>
              ) : null}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
          {health && !health.api_key_configured && (
            <div
              role="alert"
              className="mb-6 flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <div>
                <p className="font-semibold text-amber-300">GEMINI_API_KEY is not configured</p>
                <p className="mt-0.5 text-xs text-amber-200/90">
                  Open the root <code className="rounded bg-zinc-900 px-1 py-0.5">.env</code> file
                  and paste your free Gemini API key from Google AI Studio before analyzing videos.
                </p>
              </div>
            </div>
          )}

          {health && !health.ffmpeg_available && (
            <div
              role="alert"
              className="mb-6 flex items-start gap-3 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <div>
                <p className="font-semibold text-red-300">FFmpeg not detected</p>
                <p className="mt-0.5 text-xs text-red-200/90">
                  Install FFmpeg via <code className="rounded bg-zinc-900 px-1 py-0.5">setup.bat</code>{" "}
                  and restart the backend server to enable video rendering.
                </p>
              </div>
            </div>
          )}

          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/projects/:projectId" element={<ProjectDetail />} />
            <Route path="/projects/:projectId/clips/:clipId" element={<ClipEditor />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  );
}

export default App;
