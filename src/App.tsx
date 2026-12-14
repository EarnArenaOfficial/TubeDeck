import { useEffect, useState } from 'react';
import { TopBar } from './components/TopBar';
import { MediaWorkspace } from './components/MediaWorkspace';
import { RecentDownloads } from './components/RecentDownloads';
import { FormatGuide } from './components/FormatGuide';
import { SessionDrawer } from './components/SessionDrawer';
import type { RecentDownload, SessionStatus } from './types/media';

const HISTORY_STORAGE_KEY = 'tubedeck_recent_downloads_v1';

function loadStoredHistory(): RecentDownload[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [history, setHistory] = useState<RecentDownload[]>(() => loadStoredHistory());
  const [externalUrl, setExternalUrl] = useState<string | null>(null);
  const [sessionDrawerOpen, setSessionDrawerOpen] = useState(false);
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>({
    hasCookies: false,
    cookieSource: 'none',
    hasProxy: false,
  });

  useEffect(() => {
    fetch('/api/session/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SessionStatus | null) => {
        if (data) setSessionStatus(data);
      })
      .catch(() => {});
  }, []);

  const handleDownloadCompleted = (item: RecentDownload) => {
    setHistory((prev) => {
      const next = [item, ...prev.filter((p) => p.id !== item.id)].slice(0, 20);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const handleClearHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const handleSelectRecentUrl = (url: string) => {
    setExternalUrl(url);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        sessionStatus={sessionStatus}
        onOpenSession={() => setSessionDrawerOpen(true)}
      />

      <main className="flex-1">
        <MediaWorkspace
          externalUrl={externalUrl}
          onConsumeExternalUrl={() => setExternalUrl(null)}
          onOpenSession={() => setSessionDrawerOpen(true)}
          onDownloadCompleted={handleDownloadCompleted}
        />

        <RecentDownloads
          items={history}
          onSelectUrl={handleSelectRecentUrl}
          onClearHistory={handleClearHistory}
        />

        <FormatGuide />
      </main>

      <footer className="border-t border-slate-200 bg-slate-50 py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <span>TubeDeck · Personal YouTube MP3 &amp; MP4 Media Utility</span>
          <span>Use only for content you own or have permission to download.</span>
        </div>
      </footer>

      <SessionDrawer
        open={sessionDrawerOpen}
        sessionStatus={sessionStatus}
        onClose={() => setSessionDrawerOpen(false)}
        onUpdated={(status) => setSessionStatus(status)}
      />
    </div>
  );
}
