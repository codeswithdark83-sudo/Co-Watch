import React, { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  RefreshCw,
  FastForward,
  Rewind,
  Settings,
  Captions,
  Upload,
  Check
} from 'lucide-react';
import { formatTime, PLAYBACK_SPEEDS } from '../utils/mediaHelpers';

export default function CustomPlayerControls({
  isPlaying,
  currentTime,
  duration,
  volume,
  muted,
  playbackRate,
  quality,
  qualityOptions,
  captionsMode,
  customCaptionsName,
  captionDelaySec = 0,
  canControl,
  hostControlsOnly,
  isHost,
  isFullscreen,
  lastDriftInfo,
  onTogglePlay,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onRateChange,
  onQualityChange,
  onCaptionsChange,
  onUploadCaptions,
  onAdjustCaptionDelay,
  onManualSync,
  onToggleFullscreen
}) {
  const [openMenu, setOpenMenu] = useState(null); // 'quality' | 'captions' | null
  const menuWrapRef = useRef(null);
  const captionFileRef = useRef(null);

  const safeDuration = duration > 0 ? duration : 120;
  const clampedTime = Math.min(Math.max(0, currentTime || 0), safeDuration);

  useEffect(() => {
    if (!openMenu) return undefined;
    const onDocClick = (e) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const handleCaptionFileSelect = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    onUploadCaptions?.(text, file.name);
    setOpenMenu(null);
  };

  const activeQualityObj =
    (qualityOptions || []).find((q) => q.id === quality) || { id: quality, label: quality };

  return (
    <div
      ref={menuWrapRef}
      className="relative z-30 rounded-b-xl border-t border-[#D9C5FF] bg-[#F2ECFF]/95 backdrop-blur-md px-3 py-2.5 sm:px-4"
      data-testid="player-controls-bar"
    >
      <div className="flex items-center gap-3">
        <label htmlFor="video-seek-slider" className="sr-only">
          Seek video timeline
        </label>
        <input
          id="video-seek-slider"
          type="range"
          min={0}
          max={safeDuration}
          step={0.5}
          value={clampedTime}
          disabled={!canControl}
          onChange={(e) => onSeek(Number(e.target.value))}
          className="cinema-range w-full min-h-[28px]"
          aria-label="Video playback position"
        />
      </div>

      <div className="mt-1.5 flex flex-wrap md:flex-nowrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={!canControl}
            aria-label={isPlaying ? 'Pause video' : 'Play video'}
            data-testid="play-pause-btn"
            className="inline-flex h-11 min-w-[44px] items-center justify-center rounded-lg bg-[#B79AFF] px-3 text-[#1A1033] font-semibold transition hover:bg-[#C9AEFF] active:scale-[0.98] disabled:bg-[#E6D9FF] disabled:text-[#463370]"
          >
            {isPlaying ? (
              <Pause className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Play className="h-5 w-5 fill-current" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => onSeek(Math.max(0, clampedTime - 10))}
            disabled={!canControl}
            aria-label="Rewind 10 seconds"
            data-testid="seek-back-10-btn"
            className="inline-flex h-11 min-w-[44px] items-center justify-center rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-2 text-xs font-mono text-[#1A1033] transition hover:bg-[#E6D9FF] disabled:opacity-50"
          >
            <Rewind className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onSeek(Math.min(safeDuration, clampedTime + 10))}
            disabled={!canControl}
            aria-label="Forward 10 seconds"
            data-testid="seek-fwd-10-btn"
            className="inline-flex h-11 min-w-[44px] items-center justify-center rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-2 text-xs font-mono text-[#1A1033] transition hover:bg-[#E6D9FF] disabled:opacity-50"
          >
            <FastForward className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="inline-flex h-11 min-w-[44px] items-center justify-center rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] text-[#1A1033] transition hover:bg-[#E6D9FF]"
          >
            {muted || volume === 0 ? (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <div className="hidden xl:flex items-center w-16">
            <label htmlFor="volume-slider" className="sr-only">
              Volume
            </label>
            <input
              id="volume-slider"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={muted ? 0 : volume}
              onChange={(e) => onVolumeChange(Number(e.target.value))}
              className="cinema-range w-full"
              aria-label="Volume level"
            />
          </div>

          <span
            className="ml-1 font-mono text-xs text-[#1A1033] tabular-nums whitespace-nowrap"
            data-testid="player-timestamp"
          >
            {formatTime(clampedTime)} / {formatTime(safeDuration)}
          </span>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
          {/* Quick 5x Forward Speed Toggle */}
          <button
            type="button"
            disabled={!canControl}
            onClick={() => onRateChange(playbackRate === 5 ? 1 : 5)}
            aria-pressed={playbackRate === 5}
            aria-label={playbackRate === 5 ? 'Reset speed to 1x' : 'Fast forward video at 5x speed'}
            data-testid="speed-5x-btn"
            className={`inline-flex h-11 items-center gap-1 rounded-lg border px-2.5 text-xs font-mono font-semibold transition disabled:opacity-50 ${
              playbackRate === 5
                ? 'border-[#B79AFF] bg-[#B79AFF] text-[#1A1033]'
                : 'border-[#D9C5FF] bg-[#FAF7FF] text-[#1A1033] hover:bg-[#E6D9FF]'
            }`}
          >
            <FastForward className="h-3.5 w-3.5 text-[#5B3EA8]" aria-hidden="true" />
            <span>5x</span>
          </button>

          <label htmlFor="playback-rate-select" className="sr-only">
            Playback speed
          </label>
          <select
            id="playback-rate-select"
            value={playbackRate}
            disabled={!canControl}
            onChange={(e) => onRateChange(Number(e.target.value))}
            data-testid="playback-rate-select"
            className="h-11 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-2 text-xs font-mono text-[#1A1033] transition hover:bg-[#E6D9FF] disabled:opacity-50"
            aria-label="Playback speed"
          >
            {PLAYBACK_SPEEDS.map((spd) => (
              <option key={spd} value={spd}>
                {spd.toFixed(spd % 1 === 0 ? 1 : 2).replace(/\.00$/, '.0')}x
              </option>
            ))}
          </select>

          {/* Captions (CC) Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu((prev) => (prev === 'captions' ? null : 'captions'))}
              aria-expanded={openMenu === 'captions'}
              aria-haspopup="menu"
              aria-label="Captions and subtitles"
              data-testid="captions-btn"
              className={`inline-flex h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
                captionsMode !== 'off'
                  ? 'border-[#B79AFF] bg-[#E6D9FF] text-[#1A1033]'
                  : 'border-[#D9C5FF] bg-[#FAF7FF] text-[#1A1033] hover:bg-[#E6D9FF]'
              }`}
            >
              <Captions className="h-4 w-4 text-[#5B3EA8]" aria-hidden="true" />
              <span className="hidden sm:inline">
                {captionsMode === 'off'
                  ? 'CC'
                  : captionDelaySec !== 0
                  ? `CC ${captionDelaySec > 0 ? `+${captionDelaySec}` : captionDelaySec}s`
                  : 'CC On'}
              </span>
            </button>

            {openMenu === 'captions' && (
              <div
                role="menu"
                aria-label="Captions options"
                className="absolute bottom-full right-0 mb-2 w-64 rounded-xl border border-[#D9C5FF] bg-[#FAF7FF] p-2 shadow-2xl z-40"
              >
                <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#463370]">
                  Subtitles / CC
                </p>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCaptionsChange('off');
                    setOpenMenu(null);
                  }}
                  className="flex min-h-[40px] w-full items-center justify-between rounded-lg px-2.5 text-xs text-[#1A1033] hover:bg-[#E6D9FF]"
                >
                  <span>Off</span>
                  {captionsMode === 'off' && <Check className="h-3.5 w-3.5 text-[#5B3EA8]" />}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onCaptionsChange('en');
                    setOpenMenu(null);
                  }}
                  className="flex min-h-[40px] w-full items-center justify-between rounded-lg px-2.5 text-xs text-[#1A1033] hover:bg-[#E6D9FF]"
                >
                  <span>English (Synced / Auto)</span>
                  {captionsMode === 'en' && <Check className="h-3.5 w-3.5 text-[#5B3EA8]" />}
                </button>
                {customCaptionsName && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onCaptionsChange('custom');
                      setOpenMenu(null);
                    }}
                    className="flex min-h-[40px] w-full items-center justify-between rounded-lg px-2.5 text-xs text-[#1A1033] hover:bg-[#E6D9FF]"
                  >
                    <span className="truncate">{customCaptionsName}</span>
                    {captionsMode === 'custom' && <Check className="h-3.5 w-3.5 text-[#5B3EA8]" />}
                  </button>
                )}
                <input
                  ref={captionFileRef}
                  type="file"
                  accept=".vtt,.srt,text/vtt"
                  onChange={handleCaptionFileSelect}
                  className="hidden"
                  aria-label="Load subtitle file"
                />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => captionFileRef.current?.click()}
                  className="mt-1 flex min-h-[40px] w-full items-center gap-2 rounded-lg border-t border-[#D9C5FF] px-2.5 pt-1 text-xs font-medium text-[#5B3EA8] hover:bg-[#E6D9FF]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Load .vtt / .srt file</span>
                </button>

                {captionsMode !== 'off' && (
                  <div className="mt-2 border-t border-[#D9C5FF] pt-2 px-1.5">
                    <div className="flex items-center justify-between text-[11px] text-[#463370] mb-1.5">
                      <span>Caption Sync</span>
                      <span className="font-mono font-semibold text-[#5B3EA8]" data-testid="caption-delay-value">
                        {captionDelaySec > 0 ? `+${captionDelaySec}s` : `${captionDelaySec}s`}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      <button
                        type="button"
                        onClick={() => onAdjustCaptionDelay?.(captionDelaySec - 2)}
                        aria-label="Make captions 2 seconds earlier"
                        className="min-h-[34px] rounded bg-[#F2ECFF] border border-[#D9C5FF] text-[11px] font-mono text-[#1A1033] hover:bg-[#E6D9FF]"
                      >
                        -2s
                      </button>
                      <button
                        type="button"
                        data-testid="caption-earlier-btn"
                        onClick={() => onAdjustCaptionDelay?.(captionDelaySec - 0.5)}
                        aria-label="Make captions 0.5 seconds earlier"
                        className="min-h-[34px] rounded bg-[#F2ECFF] border border-[#D9C5FF] text-[11px] font-mono text-[#1A1033] hover:bg-[#E6D9FF]"
                      >
                        -0.5s
                      </button>
                      <button
                        type="button"
                        onClick={() => onAdjustCaptionDelay?.(0)}
                        aria-label="Reset caption sync to zero"
                        className="min-h-[34px] rounded bg-[#E6D9FF] border border-[#C9AEFF] text-[11px] font-mono text-[#1A1033] hover:bg-[#D9C5FF]"
                      >
                        0s
                      </button>
                      <button
                        type="button"
                        data-testid="caption-delay-btn"
                        onClick={() => onAdjustCaptionDelay?.(captionDelaySec + 0.5)}
                        aria-label="Delay captions by 0.5 seconds"
                        className="min-h-[34px] rounded bg-[#F2ECFF] border border-[#D9C5FF] text-[11px] font-mono text-[#1A1033] hover:bg-[#E6D9FF]"
                      >
                        +0.5s
                      </button>
                      <button
                        type="button"
                        onClick={() => onAdjustCaptionDelay?.(captionDelaySec + 2)}
                        aria-label="Delay captions by 2 seconds"
                        className="min-h-[34px] rounded bg-[#F2ECFF] border border-[#D9C5FF] text-[11px] font-mono text-[#1A1033] hover:bg-[#E6D9FF]"
                      >
                        +2s
                      </button>
                    </div>
                    <p className="mt-1 text-[10px] text-[#463370]">
                      Too early? Use +0.5s/+2s. Too late? Use -0.5s/-2s.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Quality Settings Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenMenu((prev) => (prev === 'quality' ? null : 'quality'))}
              aria-expanded={openMenu === 'quality'}
              aria-haspopup="menu"
              aria-label={`Video quality settings, current ${activeQualityObj.label}`}
              data-testid="quality-btn"
              className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-2.5 text-xs font-medium text-[#1A1033] transition hover:bg-[#E6D9FF]"
            >
              <Settings className="h-4 w-4 text-[#5B3EA8]" aria-hidden="true" />
              <span className="font-mono">{activeQualityObj.label}</span>
            </button>

            {openMenu === 'quality' && (
              <div
                role="menu"
                aria-label="Video quality options"
                className="absolute bottom-full right-0 mb-2 w-48 rounded-xl border border-[#D9C5FF] bg-[#FAF7FF] p-1.5 shadow-2xl z-40"
              >
                <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#463370]">
                  Stream Quality
                </p>
                {(qualityOptions || []).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onQualityChange(opt.id);
                      setOpenMenu(null);
                    }}
                    className="flex min-h-[40px] w-full items-center justify-between rounded-lg px-2.5 text-xs text-[#1A1033] hover:bg-[#E6D9FF]"
                  >
                    <span>{opt.label}</span>
                    {quality === opt.id && <Check className="h-3.5 w-3.5 text-[#5B3EA8]" />}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onManualSync}
            title={
              lastDriftInfo?.drift
                ? `Last checked drift: ${lastDriftInfo.drift}s`
                : 'Re-align playback to room clock'
            }
            className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-2.5 text-xs font-medium text-[#1A1033] transition hover:bg-[#E6D9FF]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#5B3EA8]" aria-hidden="true" />
            <span className="hidden sm:inline">Sync</span>
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            className="inline-flex h-11 min-w-[44px] items-center justify-center rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] text-[#1A1033] transition hover:bg-[#E6D9FF]"
          >
            {isFullscreen ? (
              <Minimize className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Maximize className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
