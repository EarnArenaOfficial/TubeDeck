import { ArrowUpRight, Trash2 } from 'lucide-react';
import type { RecentDownload } from '../types/media';

interface RecentDownloadsProps {
  items: RecentDownload[];
  onSelectUrl: (url: string) => void;
  onClearHistory: () => void;
}

function formatFileSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatTimeAgo(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function RecentDownloads({
  items,
  onSelectUrl,
  onClearHistory,
}: RecentDownloadsProps) {
  return (
    <section id="history" className="py-12 border-t border-slate-200 bg-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-slate-900">
              Recent Conversions
            </h2>
            <p className="text-sm text-slate-500">
              Saved locally in this browser for quick re-downloading in another format.
            </p>
          </div>
          {items.length > 0 && (
            <button
              type="button"
              onClick={onClearHistory}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear History</span>
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <div className="py-10 px-6 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 text-center space-y-1.5">
            <p className="text-sm font-medium text-slate-700">No conversions yet</p>
            <p className="text-xs text-slate-500">
              Your completed MP3 and MP4 downloads will appear here for one-click reload.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Video</th>
                  <th className="py-3 px-4 whitespace-nowrap">Format</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Size</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">When</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 max-w-md">
                      <div className="font-medium text-slate-900 truncate">{item.title}</div>
                      <div className="text-xs text-slate-500 truncate">{item.channel}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-mono text-xs text-slate-700">
                      {item.format.toUpperCase()} ·{' '}
                      {item.format === 'mp3' ? `${item.quality} kbps` : `${item.quality}p`}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap font-mono text-xs text-slate-600 tabular-nums">
                      {formatFileSize(item.fileSize)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap font-mono text-xs text-slate-500 tabular-nums">
                      {formatTimeAgo(item.createdAt)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectUrl(item.url)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-700 cursor-pointer"
                      >
                        <span>Load</span>
                        <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
