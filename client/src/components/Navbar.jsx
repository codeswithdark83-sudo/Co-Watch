import React, { useState } from 'react';
import {
  Tv,
  Copy,
  Check,
  MonitorUp,
  Bookmark,
  MessageSquare,
  UserCircle2,
  Eye
} from 'lucide-react';

export default function Navbar({
  roomId,
  viewerCount,
  connectionState,
  isSharingScreen,
  isRoomSaved,
  nickname,
  onGoLobby,
  onToggleScreenShare,
  onToggleSaveRoom,
  onOpenAuth,
  onOpenMobileDrawer
}) {
  const [copied, setCopied] = useState(false);

  const handleCopyInvite = async () => {
    if (!roomId) return;
    const url = `${window.location.origin}/room/${roomId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-[#D9C5FF] bg-[#F2ECFF] shadow-sm px-3 py-2.5 sm:px-6">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onGoLobby}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-2 text-left transition hover:bg-[#E6D9FF]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#B79AFF] text-[#1A1033] font-bold text-sm">
              <Tv className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-base font-bold tracking-tight text-[#1A1033]">
              Co-Watch
            </span>
          </button>

          {roomId && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyInvite}
                aria-label={`Copy invite link for room ${roomId}`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-2.5 text-xs font-mono text-[#1A1033] transition hover:border-[#B79AFF] hover:bg-[#E6D9FF]"
              >
                <span>Room {roomId}</span>
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-[#5B3EA8]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-[#463370]" aria-hidden="true" />
                )}
              </button>

              <span
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-2.5 py-1.5 text-xs font-medium text-[#1A1033]"
                data-testid="navbar-viewer-count"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    connectionState === 'connected' ? 'bg-[#5B3EA8]' : 'bg-amber-600'
                  }`}
                  aria-hidden="true"
                />
                <Eye className="h-3.5 w-3.5 text-[#5B3EA8]" aria-hidden="true" />
                <span>{viewerCount} Watching</span>
              </span>
            </div>
          )}
        </div>

        <nav aria-label="Workspace actions" className="flex items-center gap-2">
          {roomId && (
            <>
              <button
                type="button"
                onClick={onToggleScreenShare}
                data-testid="share-screen-btn"
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs sm:text-sm font-medium transition ${
                  isSharingScreen
                    ? 'border-rose-600 bg-rose-600 text-white hover:bg-rose-500'
                    : 'border-[#D9C5FF] bg-[#FAF7FF] text-[#1A1033] hover:bg-[#E6D9FF] hover:border-[#B79AFF]'
                }`}
              >
                <MonitorUp
                  className={`h-4 w-4 ${isSharingScreen ? 'text-white' : 'text-[#5B3EA8]'}`}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">
                  {isSharingScreen ? 'Stop Share' : 'Share Screen'}
                </span>
              </button>

              <button
                type="button"
                onClick={onToggleSaveRoom}
                aria-pressed={isRoomSaved}
                aria-label={isRoomSaved ? 'Remove room bookmark' : 'Save room bookmark'}
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border px-2.5 transition ${
                  isRoomSaved
                    ? 'border-[#B79AFF] bg-[#B79AFF] text-[#1A1033]'
                    : 'border-[#D9C5FF] bg-[#FAF7FF] text-[#1A1033] hover:bg-[#E6D9FF]'
                }`}
              >
                <Bookmark className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={onOpenMobileDrawer}
                aria-label="Open chat and participants drawer"
                data-testid="mobile-drawer-toggle"
                className="lg:hidden inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-3 text-xs font-medium text-[#1A1033] hover:bg-[#E6D9FF]"
              >
                <MessageSquare className="h-4 w-4 text-[#5B3EA8]" aria-hidden="true" />
                <span>Chat ({viewerCount})</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onOpenAuth}
            data-testid="account-modal-btn"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-3 text-xs sm:text-sm font-medium text-[#1A1033] transition hover:bg-[#E6D9FF] hover:border-[#B79AFF]"
          >
            <UserCircle2 className="h-4 w-4 text-[#5B3EA8]" aria-hidden="true" />
            <span className="max-w-[110px] truncate">{nickname || 'Account'}</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
