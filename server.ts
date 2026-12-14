import express from 'express';
import type { Request, Response } from 'express';
import { execFile, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import dotenv from 'dotenv';

dotenv.config();

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const ALLOWED_YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const MP3_BITRATES = new Set(['320', '192', '128']);
const MP4_HEIGHTS = new Set(['2160', '1440', '1080', '720', '480', '360', 'best']);

interface VideoFormatOption {
  quality: string;
  label: string;
  sublabel: string;
  codec: string;
  fps: number | null;
  estimatedBytes: number | null;
  available: boolean;
}

interface AudioFormatOption {
  quality: string;
  label: string;
  sublabel: string;
  codec: string;
  estimatedBytes: number | null;
}

interface InspectedVideo {
  videoId: string;
  canonicalUrl: string;
  title: string;
  channel: string;
  channelUrl: string | null;
  duration: number | null;
  viewCount: number | null;
  uploadDate: string | null;
  thumbnail: string;
}

interface JobRecord {
  id: string;
  videoId: string;
  title: string;
  format: 'mp3' | 'mp4';
  quality: string;
  status: 'queued' | 'downloading' | 'processing' | 'ready' | 'error' | 'cancelled';
  phase: string;
  percent: number;
  speed: string | null;
  eta: string | null;
  fileSize: number | null;
  filename: string | null;
  filePath: string | null;
  tempDir: string;
  error: string | null;
  botCheckBlocked: boolean;
  process: ChildProcess | null;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
  createdAt: number;
}

const jobs = new Map<string, JobRecord>();

let sessionCookiesContent: string | null = null;
let sessionProxyUrl: string | null = null;
let ephemeralCookiePath: string | null = null;

function extractVideoId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (VIDEO_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YT_HOSTS.has(host)) {
    return null;
  }

  if (host === 'youtu.be' || host === 'www.youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    return VIDEO_ID_REGEX.test(seg) ? seg : null;
  }

  const vParam = parsed.searchParams.get('v');
  if (vParam && VIDEO_ID_REGEX.test(vParam)) {
    return vParam;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(segments[0])) {
    const seg = segments[1];
    return VIDEO_ID_REGEX.test(seg) ? seg : null;
  }

  return null;
}

function validateProxyUrl(rawProxy: string): string | null {
  const trimmed = rawProxy.trim();
  if (!trimmed) return null;
  if (/[\s\r\n\0]/.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(parsed.protocol)) {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host === '169.254.169.254' || host === 'metadata.google.internal') {
    return null;
  }

  return parsed.toString();
}

function validateCookiesText(rawCookies: string): string | null {
  const trimmed = rawCookies.trim();
  if (!trimmed || trimmed.length > 512 * 1024) {
    return null;
  }
  const hasYouTubeLine = trimmed
    .split(/\r?\n/)
    .some((line) => {
      const l = line.trim();
      if (!l || l.startsWith('#')) return false;
      const parts = l.split('\t');
      return parts.length >= 7 && parts[0].toLowerCase().includes('youtube.com');
    });

  if (!hasYouTubeLine) {
    return null;
  }

  return trimmed + '\n';
}

function getEffectiveCookies(): { content: string | null; source: 'env' | 'session' | 'none' } {
  if (sessionCookiesContent) {
    return { content: sessionCookiesContent, source: 'session' };
  }
  const envCookies = process.env.YOUTUBE_COOKIES?.trim();
  if (envCookies) {
    return { content: envCookies, source: 'env' };
  }
  return { content: null, source: 'none' };
}

function getEffectiveProxy(): string | null {
  if (sessionProxyUrl) return sessionProxyUrl;
  const envProxy = process.env.YT_PROXY?.trim();
  return envProxy ? validateProxyUrl(envProxy) : null;
}

async function syncCookieFile(): Promise<string | null> {
  const { content } = getEffectiveCookies();
  if (!content) {
    if (ephemeralCookiePath) {
      await fsp.rm(ephemeralCookiePath, { force: true }).catch(() => {});
      ephemeralCookiePath = null;
    }
    return null;
  }

  if (!ephemeralCookiePath) {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tubedeck-auth-'));
    ephemeralCookiePath = path.join(dir, 'cookies.txt');
  }

  await fsp.writeFile(ephemeralCookiePath, content, { mode: 0o600 });
  return ephemeralCookiePath;
}

async function resolveYtDlpPath(): Promise<string> {
  const localBin = path.resolve(process.cwd(), 'node_modules/youtube-dl-exec/bin/yt-dlp');
  if (fs.existsSync(localBin)) {
    return localBin;
  }
  for (const sysPath of ['/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp']) {
    if (fs.existsSync(sysPath)) {
      return sysPath;
    }
  }
  const postinstall = path.resolve(process.cwd(), 'node_modules/youtube-dl-exec/scripts/postinstall.js');
  if (fs.existsSync(postinstall)) {
    await execFileAsync(process.execPath, [postinstall], { timeout: 60000 });
    if (fs.existsSync(localBin)) {
      return localBin;
    }
  }
  throw new Error('Media extractor binary is unavailable on this server.');
}

function resolveFfmpegPath(): string | null {
  for (const candidate of ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg']) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function sanitizeFilename(title: string, ext: 'mp3' | 'mp4'): string {
  const cleaned = title
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  const base = cleaned || 'youtube-media';
  return `${base}.${ext}`;
}

function buildAsciiFallbackFilename(filename: string): string {
  const ascii = filename
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/["\\]/g, '')
    .trim();
  return ascii || (filename.endsWith('.mp3') ? 'audio.mp3' : 'video.mp4');
}

function isBotCheckError(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('sign in to confirm') ||
    lower.includes('not a bot') ||
    lower.includes('bot_check') ||
    lower.includes('use --cookies')
  );
}

function buildDefaultMp3Options(duration: number | null): AudioFormatOption[] {
  const specs = [
    { quality: '320', label: '320 kbps', sublabel: 'Studio High · Best clarity' },
    { quality: '192', label: '192 kbps', sublabel: 'Standard · Balanced size' },
    { quality: '128', label: '128 kbps', sublabel: 'Compact · Fast download' },
  ];
  return specs.map((s) => {
    const kbps = Number(s.quality);
    const estimatedBytes = duration ? Math.round(((kbps * 1000) / 8) * duration) : null;
    return {
      quality: s.quality,
      label: s.label,
      sublabel: s.sublabel,
      codec: 'MP3 (LAME)',
      estimatedBytes,
    };
  });
}

function buildDefaultMp4Options(): VideoFormatOption[] {
  return [
    { quality: '1080', label: '1080p', sublabel: 'Full HD', codec: 'H.264 + AAC', fps: 30, estimatedBytes: null, available: true },
    { quality: '720', label: '720p', sublabel: 'HD Ready', codec: 'H.264 + AAC', fps: 30, estimatedBytes: null, available: true },
    { quality: '480', label: '480p', sublabel: 'Standard', codec: 'H.264 + AAC', fps: 30, estimatedBytes: null, available: true },
    { quality: '360', label: '360p', sublabel: 'Compact', codec: 'H.264 + AAC', fps: 30, estimatedBytes: null, available: true },
  ];
}

async function fetchOEmbedFallback(videoId: string, canonicalUrl: string): Promise<InspectedVideo> {
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
  const resp = await fetch(oembedUrl, { signal: AbortSignal.timeout(8000) });
  if (!resp.ok) {
    throw new Error('Could not load video details. Check that the video is public and the link is valid.');
  }
  const data = (await resp.json()) as {
    title?: string;
    author_name?: string;
    author_url?: string;
    thumbnail_url?: string;
  };
  return {
    videoId,
    canonicalUrl,
    title: data.title || `YouTube Video (${videoId})`,
    channel: data.author_name || 'YouTube Creator',
    channelUrl: data.author_url || null,
    duration: null,
    viewCount: null,
    uploadDate: null,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

interface YtDlpFormat {
  format_id?: string;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  height?: number | null;
  fps?: number | null;
  tbr?: number | null;
  abr?: number | null;
  filesize?: number | null;
  filesize_approx?: number | null;
}

interface YtDlpJson {
  id?: string;
  title?: string;
  uploader?: string;
  channel?: string;
  channel_url?: string;
  uploader_url?: string;
  duration?: number | null;
  view_count?: number | null;
  upload_date?: string | null;
  thumbnail?: string;
  formats?: YtDlpFormat[];
}

function buildMp4OptionsFromFormats(formats: YtDlpFormat[], duration: number | null): VideoFormatOption[] {
  const bestAudio = formats
    .filter((f) => f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none'))
    .sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0))[0];

  const audioBytes =
    bestAudio?.filesize ||
    bestAudio?.filesize_approx ||
    (bestAudio?.tbr && duration ? Math.round(((bestAudio.tbr * 1000) / 8) * duration) : 0);

  const targets: Array<{ height: number; sublabel: string }> = [
    { height: 2160, sublabel: '4K Ultra HD' },
    { height: 1440, sublabel: '2K Quad HD' },
    { height: 1080, sublabel: 'Full HD' },
    { height: 720, sublabel: 'HD Ready' },
    { height: 480, sublabel: 'Standard' },
    { height: 360, sublabel: 'Compact' },
  ];

  const options: VideoFormatOption[] = [];

  for (const target of targets) {
    const matching = formats
      .filter((f) => f.vcodec && f.vcodec !== 'none' && f.height === target.height)
      .sort((a, b) => {
        const aScore = (a.ext === 'mp4' ? 1000 : 0) + (a.tbr || 0);
        const bScore = (b.ext === 'mp4' ? 1000 : 0) + (b.tbr || 0);
        return bScore - aScore;
      });

    if (matching.length === 0) {
      continue;
    }

    const chosen = matching[0];
    const hasMuxedAudio = Boolean(chosen.acodec && chosen.acodec !== 'none');
    const videoBytes =
      chosen.filesize ||
      chosen.filesize_approx ||
      (chosen.tbr && duration ? Math.round(((chosen.tbr * 1000) / 8) * duration) : null);

    const totalBytes = videoBytes !== null ? videoBytes + (hasMuxedAudio ? 0 : audioBytes) : null;

    options.push({
      quality: String(target.height),
      label: `${target.height}p`,
      sublabel: target.sublabel,
      codec: chosen.vcodec?.startsWith('avc1') ? 'H.264 + AAC' : 'MP4 Muxed',
      fps: chosen.fps ? Math.round(chosen.fps) : null,
      estimatedBytes: totalBytes && totalBytes > 0 ? totalBytes : null,
      available: true,
    });
  }

  if (options.length === 0) {
    return buildDefaultMp4Options();
  }

  return options;
}

async function buildBaseYtDlpArgs(): Promise<string[]> {
  const args: string[] = ['--js-runtimes', 'node', '--no-warnings', '--no-playlist'];
  const cookieFile = await syncCookieFile();
  if (cookieFile) {
    args.push('--cookies', cookieFile);
  }
  const proxy = getEffectiveProxy();
  if (proxy) {
    args.push('--proxy', proxy);
  }
  return args;
}

function cleanupJob(jobId: string) {
  const job = jobs.get(jobId);
  if (!job) return;
  if (job.cleanupTimer) {
    clearTimeout(job.cleanupTimer);
    job.cleanupTimer = null;
  }
  if (job.process && !job.process.killed) {
    job.process.kill('SIGTERM');
    job.process = null;
  }
  fsp.rm(job.tempDir, { recursive: true, force: true }).catch(() => {});
  jobs.delete(jobId);
}

function scheduleJobCleanup(jobId: string, delayMs = 10 * 60 * 1000) {
  const job = jobs.get(jobId);
  if (!job) return;
  if (job.cleanupTimer) clearTimeout(job.cleanupTimer);
  job.cleanupTimer = setTimeout(() => {
    cleanupJob(jobId);
  }, delayMs);
}

function serializeJob(job: JobRecord) {
  return {
    id: job.id,
    videoId: job.videoId,
    title: job.title,
    format: job.format,
    quality: job.quality,
    status: job.status,
    phase: job.phase,
    percent: job.percent,
    speed: job.speed,
    eta: job.eta,
    fileSize: job.fileSize,
    filename: job.filename,
    error: job.error,
    botCheckBlocked: job.botCheckBlocked,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, ffmpegAvailable: Boolean(resolveFfmpegPath()) });
  });

  app.get('/api/session/status', (_req: Request, res: Response) => {
    const cookies = getEffectiveCookies();
    const proxy = getEffectiveProxy();
    res.json({
      hasCookies: Boolean(cookies.content),
      cookieSource: cookies.source,
      hasProxy: Boolean(proxy),
    });
  });

  app.post('/api/session/config', async (req: Request, res: Response) => {
    try {
      const { cookies, proxy } = (req.body || {}) as { cookies?: string; proxy?: string };

      if (typeof cookies === 'string' && cookies.trim().length > 0) {
        const validated = validateCookiesText(cookies);
        if (!validated) {
          res.status(400).json({
            error: 'Invalid Netscape cookies format. Export cookies.txt from youtube.com and paste the full contents.',
          });
          return;
        }
        sessionCookiesContent = validated;
        await syncCookieFile();
      } else if (cookies === '') {
        sessionCookiesContent = null;
        await syncCookieFile();
      }

      if (typeof proxy === 'string' && proxy.trim().length > 0) {
        const validatedProxy = validateProxyUrl(proxy);
        if (!validatedProxy) {
          res.status(400).json({
            error: 'Invalid proxy URL. Use http://, https://, or socks5:// format.',
          });
          return;
        }
        sessionProxyUrl = validatedProxy;
      } else if (proxy === '') {
        sessionProxyUrl = null;
      }

      const effective = getEffectiveCookies();
      res.json({
        hasCookies: Boolean(effective.content),
        cookieSource: effective.source,
        hasProxy: Boolean(getEffectiveProxy()),
      });
    } catch {
      res.status(500).json({ error: 'Failed to update session configuration.' });
    }
  });

  app.delete('/api/session/config', async (_req: Request, res: Response) => {
    sessionCookiesContent = null;
    sessionProxyUrl = null;
    await syncCookieFile();
    const effective = getEffectiveCookies();
    res.json({
      hasCookies: Boolean(effective.content),
      cookieSource: effective.source,
      hasProxy: Boolean(getEffectiveProxy()),
    });
  });

  app.post('/api/inspect', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const videoId = extractVideoId(rawUrl);

    if (!videoId) {
      res.status(400).json({
        error: 'Please paste a valid YouTube video or Shorts link (e.g. youtube.com/watch?v=... or youtu.be/...).',
      });
      return;
    }

    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;

    try {
      const ytDlpPath = await resolveYtDlpPath();
      const baseArgs = await buildBaseYtDlpArgs();
      const { stdout } = await execFileAsync(
        ytDlpPath,
        [...baseArgs, '--dump-single-json', '--', canonicalUrl],
        { timeout: 30000, maxBuffer: 15 * 1024 * 1024 }
      );

      const info = JSON.parse(stdout) as YtDlpJson;
      const duration = typeof info.duration === 'number' ? Math.round(info.duration) : null;

      const video: InspectedVideo = {
        videoId,
        canonicalUrl,
        title: info.title || `YouTube Video (${videoId})`,
        channel: info.channel || info.uploader || 'YouTube Creator',
        channelUrl: info.channel_url || info.uploader_url || null,
        duration,
        viewCount: typeof info.view_count === 'number' ? info.view_count : null,
        uploadDate: info.upload_date || null,
        thumbnail: info.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      };

      const formats = Array.isArray(info.formats) ? info.formats : [];
      res.json({
        status: 'ready',
        botCheckBlocked: false,
        video,
        mp3Options: buildDefaultMp3Options(duration),
        mp4Options: buildMp4OptionsFromFormats(formats, duration),
      });
    } catch (err: unknown) {
      const errObj = err as { stderr?: string; message?: string };
      const detail = `${errObj?.stderr || ''} ${errObj?.message || ''}`;

      if (isBotCheckError(detail)) {
        try {
          const fallbackVideo = await fetchOEmbedFallback(videoId, canonicalUrl);
          res.json({
            status: 'verification_required',
            botCheckBlocked: true,
            video: fallbackVideo,
            mp3Options: buildDefaultMp3Options(null),
            mp4Options: buildDefaultMp4Options(),
            message:
              'YouTube requested bot verification from this cloud server IP. Video details loaded via oEmbed — add YouTube cookies or a residential proxy in Session Setup to unlock direct MP3/MP4 downloads.',
          });
          return;
        } catch {
          res.status(403).json({
            error:
              'YouTube blocked automated access from this server IP. Add YouTube cookies or a proxy in Session Setup to continue.',
            botCheckBlocked: true,
          });
          return;
        }
      }

      if (detail.toLowerCase().includes('private video') || detail.toLowerCase().includes('unavailable')) {
        res.status(404).json({
          error: 'This YouTube video is private, deleted, or unavailable in this region.',
        });
        return;
      }

      res.status(502).json({
        error: 'Unable to inspect this YouTube link right now. Please verify the URL and try again.',
      });
    }
  });

  app.post('/api/jobs', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const format = req.body?.format === 'mp3' || req.body?.format === 'mp4' ? req.body.format : null;
    const rawQuality = typeof req.body?.quality === 'string' ? req.body.quality.trim() : '';
    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const embedMetadata = req.body?.embedMetadata !== false;

    const videoId = extractVideoId(rawUrl);
    if (!videoId || !format) {
      res.status(400).json({ error: 'Valid YouTube link and output format (mp3 or mp4) are required.' });
      return;
    }

    if (format === 'mp3' && !MP3_BITRATES.has(rawQuality)) {
      res.status(400).json({ error: 'Select a valid MP3 bitrate (320, 192, or 128 kbps).' });
      return;
    }

    if (format === 'mp4' && !MP4_HEIGHTS.has(rawQuality)) {
      res.status(400).json({ error: 'Select a valid MP4 resolution.' });
      return;
    }

    const ffmpegPath = resolveFfmpegPath();
    if (!ffmpegPath) {
      res.status(500).json({ error: 'FFmpeg media processor is not available on this server.' });
      return;
    }

    let ytDlpPath: string;
    try {
      ytDlpPath = await resolveYtDlpPath();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Extractor unavailable.';
      res.status(500).json({ error: msg });
      return;
    }

    const jobId = crypto.randomUUID();
    const tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'tubedeck-job-'));
    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;

    const safeTitle = rawTitle || `youtube-${videoId}`;
    const job: JobRecord = {
      id: jobId,
      videoId,
      title: safeTitle,
      format,
      quality: rawQuality,
      status: 'queued',
      phase: 'Resolving media stream',
      percent: 0,
      speed: null,
      eta: null,
      fileSize: null,
      filename: sanitizeFilename(safeTitle, format),
      filePath: null,
      tempDir,
      error: null,
      botCheckBlocked: false,
      process: null,
      cleanupTimer: null,
      createdAt: Date.now(),
    };

    jobs.set(jobId, job);

    const baseArgs = await buildBaseYtDlpArgs();
    const outputTemplate = path.join(tempDir, '%(id)s.%(ext)s');
    const args: string[] = [
      ...baseArgs,
      '--newline',
      '--progress',
      '--ffmpeg-location',
      ffmpegPath,
      '-o',
      outputTemplate,
    ];

    if (format === 'mp3') {
      args.push(
        '-f',
        'bestaudio/best',
        '-x',
        '--audio-format',
        'mp3',
        '--postprocessor-args',
        `ffmpeg:-b:a ${rawQuality}k -id3v2_version 3`
      );
      if (embedMetadata) {
        args.push('--embed-metadata');
      }
    } else {
      const formatSelector =
        rawQuality === 'best'
          ? 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best[ext=mp4]/best'
          : `bestvideo[height<=${rawQuality}][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=${rawQuality}]+bestaudio/best[height<=${rawQuality}][ext=mp4]/best[ext=mp4]/best`;
      args.push('-f', formatSelector, '--merge-output-format', 'mp4');
    }

    args.push('--', canonicalUrl);

    const child = spawn(ytDlpPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    job.process = child;
    job.status = 'downloading';
    job.phase = format === 'mp3' ? 'Downloading audio stream' : `Downloading ${rawQuality}p video & audio`;

    let stderrBuffer = '';

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      const lines = text.split(/\r?\n/);
      for (const line of lines) {
        const progressMatch = line.match(
          /\[download\]\s+(\d+(?:\.\d+)?)%(?:\s+of\s+~?\S+)?(?:\s+at\s+(\S+))?(?:\s+ETA\s+(\S+))?/
        );
        if (progressMatch) {
          const pct = Math.min(99, Math.max(0, Math.round(Number(progressMatch[1]))));
          job.percent = pct;
          job.speed = progressMatch[2] || null;
          job.eta = progressMatch[3] || null;
          job.status = 'downloading';
        } else if (line.includes('[ExtractAudio]')) {
          job.status = 'processing';
          job.phase = `Converting to MP3 (${rawQuality} kbps)`;
          job.percent = 96;
          job.speed = null;
          job.eta = null;
        } else if (line.includes('[Merger]') || line.includes('[VideoConvertor]')) {
          job.status = 'processing';
          job.phase = `Muxing MP4 (${rawQuality}p)`;
          job.percent = 96;
          job.speed = null;
          job.eta = null;
        }
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderrBuffer += chunk.toString('utf8');
      if (stderrBuffer.length > 16000) {
        stderrBuffer = stderrBuffer.slice(-8000);
      }
    });

    child.on('error', (err) => {
      job.status = 'error';
      job.error = err.message || 'Failed to launch media processor.';
      job.process = null;
      scheduleJobCleanup(jobId, 60 * 1000);
    });

    child.on('close', async (code) => {
      job.process = null;
      if (job.status === 'cancelled') {
        cleanupJob(jobId);
        return;
      }

      if (code !== 0) {
        job.status = 'error';
        if (isBotCheckError(stderrBuffer)) {
          job.botCheckBlocked = true;
          job.error =
            'YouTube requested bot verification on this server IP. Add YouTube session cookies or a proxy in Session Setup and try again.';
        } else {
          job.error = 'Conversion failed for this video. Please verify the link or try a different quality.';
        }
        scheduleJobCleanup(jobId, 2 * 60 * 1000);
        return;
      }

      try {
        const files = await fsp.readdir(tempDir);
        const targetExt = `.${format}`;
        const matched = files.find((f) => f.toLowerCase().endsWith(targetExt));
        if (!matched) {
          throw new Error('Converted file was not produced.');
        }

        const resolved = path.resolve(tempDir, matched);
        if (!resolved.startsWith(tempDir + path.sep)) {
          throw new Error('Invalid output file path.');
        }

        const stat = await fsp.stat(resolved);
        job.filePath = resolved;
        job.fileSize = stat.size;
        job.percent = 100;
        job.status = 'ready';
        job.phase = 'Ready to save';
        job.speed = null;
        job.eta = null;
        scheduleJobCleanup(jobId, 10 * 60 * 1000);
      } catch (e: unknown) {
        job.status = 'error';
        job.error = e instanceof Error ? e.message : 'Unable to locate converted output file.';
        scheduleJobCleanup(jobId, 60 * 1000);
      }
    });

    res.status(202).json(serializeJob(job));
  });

  app.get('/api/jobs/:id', (req: Request, res: Response) => {
    const job = jobs.get(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Download job expired or not found.' });
      return;
    }
    res.json(serializeJob(job));
  });

  app.delete('/api/jobs/:id', (req: Request, res: Response) => {
    const job = jobs.get(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    job.status = 'cancelled';
    cleanupJob(job.id);
    res.json({ ok: true });
  });

  app.get('/api/jobs/:id/download', (req: Request, res: Response) => {
    const job = jobs.get(req.params.id);
    if (!job || job.status !== 'ready' || !job.filePath || !job.filename) {
      res.status(404).json({ error: 'Converted file is not ready or has expired.' });
      return;
    }

    const resolved = path.resolve(job.filePath);
    if (!resolved.startsWith(job.tempDir + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'File no longer exists on server.' });
      return;
    }

    const mimeType = job.format === 'mp3' ? 'audio/mpeg' : 'video/mp4';
    const asciiName = buildAsciiFallbackFilename(job.filename);
    const encodedName = encodeURIComponent(job.filename);

    res.setHeader('Content-Type', mimeType);
    if (job.fileSize) {
      res.setHeader('Content-Length', String(job.fileSize));
    }
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiName}"; filename*=UTF-8''${encodedName}`
    );

    const stream = fs.createReadStream(resolved);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).end('Stream error');
      }
    });
    res.on('finish', () => {
      scheduleJobCleanup(job.id, 30 * 1000);
    });
    stream.pipe(res);
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`TubeDeck server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    for (const id of [...jobs.keys()]) {
      cleanupJob(id);
    }
    if (ephemeralCookiePath) {
      fs.rmSync(path.dirname(ephemeralCookiePath), { recursive: true, force: true });
    }
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start TubeDeck server:', err);
  process.exit(1);
});
