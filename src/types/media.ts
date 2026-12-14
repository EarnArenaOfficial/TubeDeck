export interface VideoFormatOption {
  quality: string;
  label: string;
  sublabel: string;
  codec: string;
  fps: number | null;
  estimatedBytes: number | null;
  available: boolean;
}

export interface AudioFormatOption {
  quality: string;
  label: string;
  sublabel: string;
  codec: string;
  estimatedBytes: number | null;
}

export interface InspectedVideo {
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

export interface InspectResponse {
  status: 'ready' | 'verification_required';
  botCheckBlocked: boolean;
  video: InspectedVideo;
  mp3Options: AudioFormatOption[];
  mp4Options: VideoFormatOption[];
  message?: string;
}

export interface JobStatus {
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
  error: string | null;
  botCheckBlocked: boolean;
}

export interface SessionStatus {
  hasCookies: boolean;
  cookieSource: 'env' | 'session' | 'none';
  hasProxy: boolean;
}

export interface RecentDownload {
  id: string;
  videoId: string;
  url: string;
  title: string;
  channel: string;
  thumbnail: string;
  format: 'mp3' | 'mp4';
  quality: string;
  fileSize: number | null;
  createdAt: number;
}
