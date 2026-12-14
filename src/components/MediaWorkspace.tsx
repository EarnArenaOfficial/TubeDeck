import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Film,
  KeyRound,
  Loader2,
  Music,
  Play,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type {
  InspectResponse,
  JobStatus,
  RecentDownload,
} from '../types/media';

interface MediaWorkspaceProps {
  externalUrl: string | null;
  onConsumeExternalUrl: () => void;
  onOpenSession: () => void;
  onDownloadCompleted: (item: RecentDownload) => void;
}

const EXAMPLE_LINKS = [
  {
    label: 'Big Buck Bunny (4K)',
    url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
  },
  {
    label: 'Me at the zoo',
    url: 'https://www.youtube.com/watch?v=jNQXAC9IVRw',
  },
];

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return 'Duration unavailable';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return 'Auto size';
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatViews(count: number | null): string | null {
  if (!count || count <= 0) return null;
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M views`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}K views`;
  return `${count} views`;
}

export function MediaWorkspace({
  externalUrl,
  onConsumeExternalUrl,
  onOpenSession,
  onDownloadCompleted,
}: MediaWorkspaceProps) {
  const [urlInput, setUrlInput] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [clipboardNotice, setClipboardNotice] = useState<string | null>(null);
  const [inspected, setInspected] = useState<InspectResponse | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [showEmbedPlayer, setShowEmbedPlayer] = useState(false);

  const [format, setFormat] = useState<'mp3' | 'mp4'>('mp3');
  const [mp3Quality, setMp3Quality] = useState('320');
  const [mp4Quality, setMp4Quality] = useState('1080');
  const [embedMetadata, setEmbedMetadata] = useState(true);

  const [job, setJob] = useState<JobStatus | null>(null);
  const [startingJob, setStartingJob] = useState(false);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoSavedJobIdRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const stopPolling = () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => stopPolling();
  }, []);

  const inspectUrl = async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setInspectError('Paste a YouTube video or Shorts URL first.');
      inputRef.current?.focus();
      return;
    }

    stopPolling();
    setJob(null);
    setInspecting(true);
    setInspectError(null);
    setClipboardNotice(null);
    setThumbFailed(false);
    setShowEmbedPlayer(false);

    try {
      const resp = await fetch('/api/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await resp.json();

      if (!resp.ok) {
        setInspected(null);
        setInspectError(data.error || 'Unable to inspect this YouTube URL.');
        return;
      }

      const payload = data as InspectResponse;
      setInspected(payload);
      if (payload.mp4Options.length > 0) {
        const preferred =
          payload.mp4Options.find((o) => o.quality === '1080') ||
          payload.mp4Options.find((o) => o.quality === '720') ||
          payload.mp4Options[0];
        setMp4Quality(preferred.quality);
      }
      if (payload.mp3Options.length > 0) {
        setMp3Quality(payload.mp3Options[0].quality);
      }
    } catch {
      setInspected(null);
      setInspectError('Could not reach the server. Please try again.');
    } finally {
      setInspecting(false);
    }
  };

  useEffect(() => {
    if (externalUrl) {
      setUrlInput(externalUrl);
      onConsumeExternalUrl();
      inspectUrl(externalUrl);
    }
  }, [externalUrl]);

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    inspectUrl(urlInput);
  };

  const handlePasteClick = async () => {
    setClipboardNotice(null);
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        setUrlInput(text.trim());
        inspectUrl(text.trim());
      } else {
        setClipboardNotice('Clipboard is empty. Paste a YouTube link with Ctrl+V / Cmd+V.');
        inputRef.current?.focus();
      }
    } catch {
      setClipboardNotice('Clipboard access blocked by browser. Press Ctrl+V / Cmd+V in the box.');
      inputRef.current?.focus();
    }
  };

  const handleClear = () => {
    stopPolling();
    setUrlInput('');
    setInspected(null);
    setInspectError(null);
    setClipboardNotice(null);
    setJob(null);
    setShowEmbedPlayer(false);
    inputRef.current?.focus();
  };

  const triggerBrowserSave = (jobId: string, filename: string) => {
    const link = document.createElement('a');
    link.href = `/api/jobs/${encodeURIComponent(jobId)}/download`;
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const startDownloadJob = async () => {
    if (!inspected) return;
    stopPolling();
    setStartingJob(true);
    autoSavedJobIdRef.current = null;

    const selectedQuality = format === 'mp3' ? mp3Quality : mp4Quality;

    try {
      const resp = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: inspected.video.canonicalUrl,
          title: inspected.video.title,
          format,
          quality: selectedQuality,
          embedMetadata,
        }),
      });

      const data = await resp.json();
      if (!resp.ok) {
        setJob({
          id: 'failed',
          videoId: inspected.video.videoId,
          title: inspected.video.title,
          format,
          quality: selectedQuality,
          status: 'error',
          phase: 'Failed to start',
          percent: 0,
          speed: null,
          eta: null,
          fileSize: null,
          filename: null,
          error: data.error || 'Could not start conversion.',
          botCheckBlocked: Boolean(data.botCheckBlocked),
        });
        setStartingJob(false);
        return;
      }

      const initialJob = data as JobStatus;
      setJob(initialJob);
      setStartingJob(false);

      pollTimerRef.current = setInterval(async () => {
        try {
          const pollResp = await fetch(`/api/jobs/${encodeURIComponent(initialJob.id)}`);
          if (!pollResp.ok) {
            stopPolling();
            return;
          }
          const updated = (await pollResp.json()) as JobStatus;
          setJob(updated);

          if (updated.status === 'ready') {
            stopPolling();
            if (autoSavedJobIdRef.current !== updated.id) {
              autoSavedJobIdRef.current = updated.id;
              triggerBrowserSave(
                updated.id,
                updated.filename || `${updated.title}.${updated.format}`
              );
              onDownloadCompleted({
                id: updated.id,
                videoId: inspected.video.videoId,
                url: inspected.video.canonicalUrl,
                title: inspected.video.title,
                channel: inspected.video.channel,
                thumbnail: inspected.video.thumbnail,
                format: updated.format,
                quality: updated.quality,
                fileSize: updated.fileSize,
                createdAt: Date.now(),
              });
            }
          } else if (updated.status === 'error' || updated.status === 'cancelled') {
            stopPolling();
          }
        } catch {
          stopPolling();
        }
      }, 700);
    } catch {
      setStartingJob(false);
    }
  };

  const handleCancelJob = async () => {
    if (!job || job.id === 'failed') {
      setJob(null);
      return;
    }
    stopPolling();
    try {
      await fetch(`/api/jobs/${encodeURIComponent(job.id)}`, { method: 'DELETE' });
    } catch {
      // ignore network error on cancel
    }
    setJob(null);
  };

  const activeJobBusy =
    startingJob ||
    (job !== null && (job.status === 'queued' || job.status === 'downloading' || job.status === 'processing'));

  const viewsLabel = inspected ? formatViews(inspected.video.viewCount) : null;

  return (
    <section id="converter" className="pt-10 pb-12 sm:pt-14 sm:pb-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="max-w-3xl space-y-3">
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 text-balance leading-[1.12]">
            Convert YouTube links to crisp MP3 audio or MP4 video.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
            Paste a video, Shorts, or music link below to inspect available qualities and save
            directly to your device.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 space-y-4">
          <form onSubmit={handleFormSubmit} className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1 flex items-center">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                type="text"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... or youtu.be/..."
                aria-label="YouTube video URL"
                className="w-full h-12 pl-10 pr-24 rounded-xl border border-slate-300 bg-slate-50/50 text-sm sm:text-base text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-600 transition-colors"
              />
              <div className="absolute right-2 flex items-center gap-1">
                {urlInput ? (
                  <button
                    type="button"
                    onClick={handleClear}
                    aria-label="Clear URL"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handlePasteClick}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Paste</span>
                  </button>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={inspecting}
              className="h-12 px-6 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 active:scale-[0.99] disabled:opacity-60 transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
            >
              {inspecting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Inspecting...</span>
                </>
              ) : (
                <span>Inspect Video</span>
              )}
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-2">
              <span>Try example:</span>
              {EXAMPLE_LINKS.map((sample, idx) => (
                <span key={sample.url} className="inline-flex items-center gap-2">
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <button
                    type="button"
                    onClick={() => {
                      setUrlInput(sample.url);
                      inspectUrl(sample.url);
                    }}
                    className="font-medium text-slate-700 hover:text-red-600 underline underline-offset-2 cursor-pointer transition-colors"
                  >
                    {sample.label}
                  </button>
                </span>
              ))}
            </div>
            <span className="font-mono text-slate-400">Supports Watch, Shorts, Music &amp; youtu.be</span>
          </div>

          {clipboardNotice && (
            <p className="text-xs text-slate-600 pt-1">{clipboardNotice}</p>
          )}

          {inspectError && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-red-50 border border-red-200 flex items-start justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="text-sm text-red-800">{inspectError}</p>
              </div>
            </div>
          )}
        </div>

        {inspecting && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 grid grid-cols-1 lg:grid-cols-12 gap-8 animate-pulse">
            <div className="lg:col-span-5 space-y-4">
              <div className="aspect-video rounded-xl bg-slate-200" />
              <div className="h-5 bg-slate-200 rounded w-4/5" />
              <div className="h-4 bg-slate-100 rounded w-1/2" />
            </div>
            <div className="lg:col-span-7 space-y-4">
              <div className="h-10 bg-slate-100 rounded-xl w-56" />
              <div className="h-16 bg-slate-100 rounded-xl" />
              <div className="h-16 bg-slate-100 rounded-xl" />
              <div className="h-12 bg-slate-200 rounded-xl" />
            </div>
          </div>
        )}

        {!inspecting && inspected && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-8 space-y-6">
            {inspected.botCheckBlocked && (
              <div
                role="status"
                className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-amber-950">
                      Server verification needed for direct downloads
                    </p>
                    <p className="text-xs text-amber-800 leading-relaxed">
                      {inspected.message}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenSession}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-900 text-white text-xs font-semibold hover:bg-amber-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Cookies / Proxy</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-5 flex flex-col justify-between space-y-4">
                <div className="space-y-4">
                  <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-slate-900 border border-slate-200">
                    {showEmbedPlayer ? (
                      <iframe
                        src={`https://www.youtube-nocookie.com/embed/${inspected.video.videoId}?autoplay=1`}
                        title={inspected.video.title}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        className="w-full h-full border-0"
                      />
                    ) : !thumbFailed ? (
                      <>
                        <img
                          src={inspected.video.thumbnail}
                          alt={inspected.video.title}
                          referrerPolicy="no-referrer"
                          onError={() => setThumbFailed(true)}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent flex items-end justify-between p-3.5">
                          <button
                            type="button"
                            onClick={() => setShowEmbedPlayer(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/95 text-slate-900 text-xs font-semibold hover:bg-white transition-colors cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                            <span>Preview Video</span>
                          </button>
                          {inspected.video.duration !== null && (
                            <span className="font-mono text-xs font-medium text-white tabular-nums">
                              {formatDuration(inspected.video.duration)}
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex flex-col items-center justify-center p-6 text-center gap-3">
                        <Film className="w-8 h-8 text-slate-400" aria-hidden="true" />
                        <p className="text-sm font-medium text-slate-200 line-clamp-2">
                          {inspected.video.title}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <h2 className="font-display text-lg sm:text-xl font-semibold text-slate-900 leading-snug text-balance">
                      {inspected.video.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-medium text-slate-700">
                        {inspected.video.channel}
                      </span>
                      {inspected.video.duration !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {formatDuration(inspected.video.duration)}
                          </span>
                        </>
                      )}
                      {viewsLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{viewsLabel}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{inspected.video.videoId}</span>
                    </div>
                  </div>
                </div>

                {showEmbedPlayer && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowEmbedPlayer(false)}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
                    >
                      Back to thumbnail
                    </button>
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 flex flex-col justify-between space-y-6 lg:border-l lg:border-slate-200 lg:pl-8">
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-slate-900">
                      Output Format &amp; Quality
                    </span>

                    <div
                      role="tablist"
                      aria-label="Output format"
                      className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={format === 'mp3'}
                        disabled={activeJobBusy}
                        onClick={() => setFormat('mp3')}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer disabled:cursor-not-allowed ${
                          format === 'mp3'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Music className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>MP3 Audio</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={format === 'mp4'}
                        disabled={activeJobBusy}
                        onClick={() => setFormat('mp4')}
                        className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-all whitespace-nowrap cursor-pointer disabled:cursor-not-allowed ${
                          format === 'mp4'
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Film className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>MP4 Video</span>
                      </button>
                    </div>
                  </div>

                  {format === 'mp3' ? (
                    <div className="space-y-2.5">
                      {inspected.mp3Options.map((opt) => {
                        const selected = mp3Quality === opt.quality;
                        return (
                          <button
                            key={opt.quality}
                            type="button"
                            disabled={activeJobBusy}
                            onClick={() => setMp3Quality(opt.quality)}
                            className={`w-full px-4 py-3.5 rounded-xl border text-left flex items-center justify-between gap-4 transition-all cursor-pointer disabled:opacity-60 ${
                              selected
                                ? 'border-red-600 bg-red-50/50'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                  selected ? 'border-red-600' : 'border-slate-300'
                                }`}
                              >
                                {selected && (
                                  <span className="w-2 h-2 rounded-full bg-red-600" />
                                )}
                              </span>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900">
                                  {opt.label}
                                </div>
                                <div className="text-xs text-slate-500 truncate">
                                  {opt.sublabel} · {opt.codec}
                                </div>
                              </div>
                            </div>
                            <span className="font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap shrink-0">
                              {formatBytes(opt.estimatedBytes)}
                            </span>
                          </button>
                        );
                      })}

                      <label className="flex items-center gap-2.5 pt-1 text-xs text-slate-600 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={embedMetadata}
                          disabled={activeJobBusy}
                          onChange={(e) => setEmbedMetadata(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-red-600 focus:ring-red-600"
                        />
                        <span>Embed video title &amp; channel into MP3 ID3 tags</span>
                      </label>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {inspected.mp4Options.map((opt) => {
                        const selected = mp4Quality === opt.quality;
                        return (
                          <button
                            key={opt.quality}
                            type="button"
                            disabled={activeJobBusy}
                            onClick={() => setMp4Quality(opt.quality)}
                            className={`w-full px-4 py-3.5 rounded-xl border text-left flex items-center justify-between gap-4 transition-all cursor-pointer disabled:opacity-60 ${
                              selected
                                ? 'border-red-600 bg-red-50/50'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                                  selected ? 'border-red-600' : 'border-slate-300'
                                }`}
                              >
                                {selected && (
                                  <span className="w-2 h-2 rounded-full bg-red-600" />
                                )}
                              </span>
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-slate-900">
                                  {opt.label}
                                  {opt.fps && opt.fps > 30 ? ` · ${opt.fps} fps` : ''}
                                </div>
                                <div className="text-xs text-slate-500 truncate">
                                  {opt.sublabel} · {opt.codec}
                                </div>
                              </div>
                            </div>
                            <span className="font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap shrink-0">
                              {formatBytes(opt.estimatedBytes)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="space-y-3 pt-2">
                  {job && (
                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="font-medium text-slate-900">
                          {job.status === 'error' ? 'Conversion error' : job.phase}
                        </span>
                        <span className="font-mono text-slate-600 tabular-nums whitespace-nowrap">
                          {job.status === 'ready'
                            ? formatBytes(job.fileSize)
                            : job.status === 'error'
                              ? 'Stopped'
                              : `${job.percent}%${job.speed ? ` · ${job.speed}` : ''}${job.eta ? ` · ETA ${job.eta}` : ''}`}
                        </span>
                      </div>

                      {job.status !== 'error' && (
                        <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                          <div
                            className={`h-full transition-all duration-200 ${
                              job.status === 'ready' ? 'bg-emerald-600' : 'bg-red-600'
                            }`}
                            style={{ width: `${Math.max(4, job.percent)}%` }}
                          />
                        </div>
                      )}

                      {job.status === 'error' && job.error && (
                        <div className="space-y-2">
                          <p className="text-xs text-red-700 leading-relaxed">{job.error}</p>
                          {job.botCheckBlocked && (
                            <button
                              type="button"
                              onClick={onOpenSession}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 hover:text-red-800 underline underline-offset-2 cursor-pointer"
                            >
                              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Open Session Setup</span>
                            </button>
                          )}
                        </div>
                      )}

                      {job.status === 'ready' && (
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                            <span>File ready and saved to your browser downloads.</span>
                          </div>
                          <a
                            href={`/api/jobs/${encodeURIComponent(job.id)}/download`}
                            download={job.filename || undefined}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Save Again</span>
                          </a>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={activeJobBusy}
                      onClick={startDownloadJob}
                      className="flex-1 h-12 px-6 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 active:scale-[0.99] disabled:opacity-60 transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
                    >
                      {activeJobBusy ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          <span>Preparing {format.toUpperCase()}...</span>
                        </>
                      ) : (
                        <>
                          <Download className="w-4 h-4" aria-hidden="true" />
                          <span>
                            Download {format.toUpperCase()} (
                            {format === 'mp3' ? `${mp3Quality} kbps` : `${mp4Quality}p`})
                          </span>
                        </>
                      )}
                    </button>

                    {activeJobBusy ? (
                      <button
                        type="button"
                        onClick={handleCancelJob}
                        className="h-12 px-4 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        Cancel
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => inspectUrl(inspected.video.canonicalUrl)}
                        title="Re-inspect formats"
                        aria-label="Re-inspect formats"
                        className="h-12 px-4 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors inline-flex items-center justify-center cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
