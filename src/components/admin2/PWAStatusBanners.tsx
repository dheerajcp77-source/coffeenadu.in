import { useEffect, useState } from 'react';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { applyPwaUpdate, subscribeToPwaUpdate } from '../../pwa/registerSW';

export function PWAStatusBanners() {
  const { isOnline, justReconnected } = useOnlineStatus();
  const [hasUpdate, setHasUpdate] = useState(false);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    return subscribeToPwaUpdate(setHasUpdate);
  }, []);

  if (isOnline && !justReconnected && !hasUpdate) {
    return null;
  }

  return (
    <div className="space-y-2 border-b border-slate-200 bg-slate-50 px-4 py-2 dark:border-slate-800 dark:bg-[#0F172A] sm:px-6">
      {!isOnline && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-950 dark:border-rose-700/40 dark:bg-rose-950/40 dark:text-rose-200"
        >
          <span className="flex items-center gap-2 font-semibold">
            <WifiOff className="h-4 w-4 shrink-0" />
            You are offline — publishing, uploads, and live admin APIs require an active internet connection.
          </span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-bold text-rose-900 hover:bg-rose-50 dark:bg-rose-900/40 dark:text-rose-100"
          >
            Retry
          </button>
        </div>
      )}

      {isOnline && justReconnected && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 dark:border-emerald-700/50 dark:bg-emerald-950/40 dark:text-emerald-200"
        >
          <Wifi className="h-4 w-4 shrink-0" />
          Connection restored — CoffeeNadu Admin is synced with the live backend.
        </div>
      )}

      {hasUpdate && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-xs text-[#0F172A] dark:border-[#3B82F6]/40 dark:bg-[#1E3A8A]/40 dark:text-[#DBEAFE]"
        >
          <span className="font-semibold">
            A new version of CoffeeNadu Admin is ready.
          </span>
          <button
            type="button"
            disabled={updating}
            onClick={() => {
              setUpdating(true);
              void applyPwaUpdate();
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#2563EB] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
          >
            <RefreshCw className={`h-3 w-3 ${updating ? 'animate-spin' : ''}`} />
            {updating ? 'Updating…' : 'Update Now'}
          </button>
        </div>
      )}
    </div>
  );
}
