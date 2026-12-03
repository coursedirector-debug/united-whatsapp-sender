import { KeyRound } from 'lucide-react';

interface TopBarProps {
  socketConnected: boolean;
  activeSystemsCount: number;
  maxSystems: number;
  isWhatsappReady: boolean;
  onOpenSetup: () => void;
}

export function TopBar({
  socketConnected,
  activeSystemsCount,
  maxSystems,
  isWhatsappReady,
  onOpenSetup,
}: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200 print:hidden">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Clean single-line wordmark */}
        <a
          href="#top"
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          United WhatsApp Sender
        </a>

        {/* Zone 2: Live connection & 10-system status */}
        <div className="hidden sm:flex items-center gap-2 text-xs font-medium text-emerald-700 whitespace-nowrap shrink-0">
          <span
            className={`w-2 h-2 rounded-full ${
              socketConnected ? 'bg-emerald-600' : 'bg-amber-500'
            }`}
            aria-hidden="true"
          />
          <span className="tabular-nums">
            {socketConnected ? 'Connected' : 'Reconnecting'} · Active Systems:{' '}
            {activeSystemsCount}/{maxSystems}
          </span>
          {!isWhatsappReady && (
            <>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <span className="text-amber-700">WhatsApp Not Linked</span>
            </>
          )}
        </div>

        {/* Zone 3: Single primary Setup / Sync Key button */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onOpenSetup}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <KeyRound className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
            <span>Setup / Sync Key</span>
          </button>
        </div>
      </div>
    </header>
  );
}
