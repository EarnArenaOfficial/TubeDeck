import { useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { KeyRound, ShieldCheck, Trash2, Upload, X } from 'lucide-react';
import type { SessionStatus } from '../types/media';

interface SessionDrawerProps {
  open: boolean;
  sessionStatus: SessionStatus;
  onClose: () => void;
  onUpdated: (status: SessionStatus) => void;
}

export function SessionDrawer({
  open,
  sessionStatus,
  onClose,
  onUpdated,
}: SessionDrawerProps) {
  const [cookiesText, setCookiesText] = useState('');
  const [proxyUrl, setProxyUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  if (!open) return null;

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      setError('Cookie file is too large (max 512 KB).');
      return;
    }
    const content = await file.text();
    setCookiesText(content);
    setError(null);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFeedback(null);

    try {
      const payload: { cookies?: string; proxy?: string } = {};
      if (cookiesText.trim()) payload.cookies = cookiesText;
      if (proxyUrl.trim()) payload.proxy = proxyUrl.trim();

      if (!payload.cookies && !payload.proxy) {
        setError('Paste Netscape cookies.txt content or enter a proxy URL first.');
        setSaving(false);
        return;
      }

      const resp = await fetch('/api/session/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || 'Could not save session configuration.');
        setSaving(false);
        return;
      }

      onUpdated(data);
      setCookiesText('');
      setProxyUrl('');
      setFeedback('Session credentials saved in server memory.');
    } catch {
      setError('Network error while saving configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const resp = await fetch('/api/session/config', { method: 'DELETE' });
      const data = await resp.json();
      onUpdated(data);
      setCookiesText('');
      setProxyUrl('');
      setFeedback('Cleared temporary session credentials.');
    } catch {
      setError('Failed to clear session configuration.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-drawer-title"
    >
      <div className="w-full max-w-lg bg-white h-full overflow-y-auto border-l border-slate-200 flex flex-col">
        <div className="px-6 py-5 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-slate-700" aria-hidden="true" />
            <h2
              id="session-drawer-title"
              className="font-display text-lg font-semibold text-slate-900"
            >
              Session Verification Setup
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup drawer"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 flex-1">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-slate-900">Current Server Status</span>
              <span className="font-mono text-xs text-slate-600 tabular-nums">
                {sessionStatus.hasCookies
                  ? `Cookies active (${sessionStatus.cookieSource})`
                  : 'No cookies loaded'}
                {' · '}
                {sessionStatus.hasProxy ? 'Proxy active' : 'Direct IP'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              YouTube sometimes asks cloud server IPs to confirm you are not a bot. Providing
              temporary Netscape cookies or a residential proxy keeps downloads running smoothly.
              Credentials stay strictly in server memory for your active session.
            </p>
          </div>

          <form onSubmit={handleSave} className="space-y-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="cookies-input"
                  className="text-sm font-medium text-slate-900"
                >
                  YouTube Cookies (Netscape cookies.txt)
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Upload .txt</span>
                  <input
                    type="file"
                    accept=".txt,text/plain"
                    onChange={handleFileUpload}
                    className="sr-only"
                  />
                </label>
              </div>
              <textarea
                id="cookies-input"
                rows={6}
                value={cookiesText}
                onChange={(e) => setCookiesText(e.target.value)}
                placeholder="# Netscape HTTP Cookie File&#10;.youtube.com&#9;TRUE&#9;/&#9;TRUE&#9;..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-mono text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-600"
              />
              <p className="text-xs text-slate-500">
                Export cookies from an active YouTube session using a browser extension like
                &ldquo;Get cookies.txt LOCALLY&rdquo;.
              </p>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="proxy-input"
                className="text-sm font-medium text-slate-900 block"
              >
                Optional Outbound Proxy URL
              </label>
              <input
                id="proxy-input"
                type="url"
                value={proxyUrl}
                onChange={(e) => setProxyUrl(e.target.value)}
                placeholder="http://user:password@proxy-host:8080"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-mono text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-600"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium"
              >
                {error}
              </div>
            )}

            {feedback && (
              <div
                role="status"
                className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium flex items-center gap-2"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{feedback}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              {(sessionStatus.cookieSource === 'session' || sessionStatus.hasProxy) ? (
                <button
                  type="button"
                  onClick={handleClear}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Clear Session</span>
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 text-xs font-medium rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {saving ? 'Saving...' : 'Save Configuration'}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
