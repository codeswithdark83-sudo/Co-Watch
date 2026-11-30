import React, { useEffect, useMemo, useRef, useState } from 'react';
import ReactPlayer from 'react-player';
import { MonitorUp, AlertTriangle, RefreshCw, Play, Lock, FastForward, Captions } from 'lucide-react';
import FloatingReactions from './FloatingReactions';
import CustomPlayerControls from './CustomPlayerControls';
import {
  detectMediaFormat,
  formatTime,
  OUTER_SPACE_CAPTIONS,
  parseSubtitleFile,
  QUALITY_PRESETS
} from '../utils/mediaHelpers';

const DEMO_DURATION_SEC = 120;

const DEMO_CANVAS_SIZES = {
  auto: { w: 960, h: 540 },
  '1080p': { w: 1920, h: 1080 },
  '720p': { w: 1280, h: 720 },
  '480p': { w: 854, h: 480 },
  '360p': { w: 640, h: 360 }
};

export default function VideoPlayerStage({
  playback,
  canControl,
  hostControlsOnly,
  isHost,
  reactions,
  screenShare,
  localScreenStream,
  remoteScreenStream,
  lastDriftInfo,
  playerRef,
  stageSeekRef,
  localDemoStateRef,
  onPlayPause,
  onSeek,
  onRateChange,
  onEnded,
  onDuration,
  onProgress,
  onManualSync,
  onSwitchToOfflineDemo,
  onStopScreenShare
}) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const screenVideoRef = useRef(null);

  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const [autoplayMutedNotice, setAutoplayMutedNotice] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [mediaError, setMediaError] = useState(null);
  const [localTime, setLocalTime] = useState(playback.currentTime || 0);
  const [duration, setDuration] = useState(playback.duration || DEMO_DURATION_SEC);
  const [quality, setQuality] = useState('auto');
  const [hlsQualityOptions, setHlsQualityOptions] = useState(null);
  const [captionsMode, setCaptionsMode] = useState('off'); // 'off' | 'en' | 'custom'
  const [customCues, setCustomCues] = useState([]);
  const [customCaptionsName, setCustomCaptionsName] = useState('');
  const [captionDelaySec, setCaptionDelaySec] = useState(0);
  const [stageHovered, setStageHovered] = useState(false);
  const [lockNotice, setLockNotice] = useState(false);
  const [seekNotice, setSeekNotice] = useState(null);
  const [proxyForcedForUrl, setProxyForcedForUrl] = useState(null);
  const [proxyDisabledForUrl, setProxyDisabledForUrl] = useState(null);
  const [proxyStatus, setProxyStatus] = useState(null);
  const lastSeekRef = useRef({ target: 0, at: 0 });
  const isPlayingRef = useRef(playback.isPlaying);
  isPlayingRef.current = playback.isPlaying;

  const mediaFormat = detectMediaFormat(playback.mediaUrl);
  const isLocalDemo = mediaFormat === 'local-demo';
  const isYouTube = mediaFormat === 'youtube';
  const isExternalHttpStream = Boolean(
    playback.mediaUrl &&
      /^https?:\/\//i.test(playback.mediaUrl) &&
      !isLocalDemo &&
      !isYouTube &&
      mediaFormat !== 'twitch' &&
      mediaFormat !== 'hls'
  );
  const shouldUseProxy = Boolean(
    isExternalHttpStream &&
      proxyDisabledForUrl !== playback.mediaUrl &&
      (mediaFormat === 'stream' || proxyForcedForUrl === playback.mediaUrl)
  );
  const effectiveMediaUrl = shouldUseProxy
    ? `/api/stream-proxy?url=${encodeURIComponent(playback.mediaUrl)}`
    : playback.mediaUrl;
  const activeScreenStream = localScreenStream || remoteScreenStream;
  const effectiveSpeed = playback.playbackRate || 1;
  const qualityOptions = hlsQualityOptions || QUALITY_PRESETS;

  // Reset per-stream error and HLS levels when media URL changes.
  useEffect(() => {
    setMediaError(null);
    setSeekNotice(null);
    setAutoplayMutedNotice(false);
    setProxyStatus(null);
    setHlsQualityOptions(null);
    if (isLocalDemo) {
      setIsLoading(false);
      setDuration(DEMO_DURATION_SEC);
      onDuration?.(DEMO_DURATION_SEC);
    } else {
      setIsLoading(true);
    }
  }, [playback.mediaUrl, isLocalDemo]);

  // Poll local backend stream-cache progress when seek-cache proxy is active.
  useEffect(() => {
    if (!shouldUseProxy || !playback.mediaUrl) return undefined;
    let active = true;

    const pollStatus = async () => {
      try {
        const res = await fetch(
          `/api/stream-proxy/status?url=${encodeURIComponent(playback.mediaUrl)}`
        );
        if (!res.ok || !active) return;
        const data = await res.json();
        if (active) setProxyStatus(data);
      } catch {
        // Ignore transient poll errors.
      }
    };

    pollStatus();
    const timer = window.setInterval(pollStatus, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [shouldUseProxy, playback.mediaUrl]);

  // Clear loading spinner if remote stream stalls for >12s with no playable frames.
  useEffect(() => {
    if (!isLoading || isLocalDemo || activeScreenStream || mediaError) return undefined;
    const timer = window.setTimeout(() => {
      const internal = playerRef.current?.getInternalPlayer?.();
      if (internal && typeof internal.readyState === 'number' && internal.readyState >= 2) {
        setIsLoading(false);
        return;
      }
      setIsLoading(false);
      setMediaError(
        'This stream link timed out or restricts playback to the original IP/device (common on tokenized movie links). Ask the host to use "Share Screen" (with tab audio), "Upload MP4", or a public video URL.'
      );
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [isLoading, isLocalDemo, activeScreenStream, mediaError, playerRef]);

  // Register safe seek helper so initial-sync and drift checks respect progressive cache bounds
  // and skip invalid seeks on non-Range hosts.
  useEffect(() => {
    if (!stageSeekRef) return undefined;
    stageSeekRef.current = (targetSec) => {
      const player = playerRef.current;
      if (!player || typeof player.seekTo !== 'function') return;
      let safeTarget = Math.max(0, Number(targetSec) || 0);

      if (
        shouldUseProxy &&
        proxyStatus &&
        !proxyStatus.upstreamSupportsRanges &&
        proxyStatus.status === 'downloading' &&
        proxyStatus.totalBytes > 0 &&
        duration > 0
      ) {
        const cachedSec = (proxyStatus.bytesDownloaded / proxyStatus.totalBytes) * duration;
        safeTarget = Math.min(safeTarget, Math.max(0, Math.floor(cachedSec - 1)));
      } else if (!shouldUseProxy && !isYouTube) {
        const internal = player.getInternalPlayer?.();
        // Wait until metadata + seekable ranges are available before seeking direct streams,
        // otherwise ReactPlayer queues seekOnPlay and stalls non-Range streams.
        if (!internal || internal.readyState < 1) {
          return;
        }
        if (internal.seekable) {
          const maxSeekable =
            internal.seekable.length > 0
              ? internal.seekable.end(internal.seekable.length - 1)
              : 0;
          if ((internal.seekable.length === 0 || (duration > 10 && maxSeekable < 1)) && safeTarget > 2) {
            return;
          }
        }
      }

      player.seekTo(safeTarget, 'seconds', Boolean(isPlayingRef.current));
      setLocalTime(safeTarget);
    };
    return () => {
      stageSeekRef.current = null;
    };
  }, [stageSeekRef, playerRef, shouldUseProxy, isYouTube, proxyStatus, duration]);

  // Attach native <video> lifecycle guards so seeking/forwarding on direct streams
  // never leaves the player paused or stuck on the loading spinner.
  useEffect(() => {
    if (isLocalDemo || isYouTube || activeScreenStream) return undefined;

    let attachedVideo = null;

    const handleSeekedOrCanPlay = () => {
      setIsLoading(false);
      if (!attachedVideo) return;

      const recentSeek = lastSeekRef.current;
      if (
        recentSeek.at &&
        Date.now() - recentSeek.at < 8000 &&
        recentSeek.target > 5 &&
        attachedVideo.currentTime < 1.5 &&
        attachedVideo.seekable &&
        attachedVideo.seekable.length === 0
      ) {
        setSeekNotice('This stream host does not support HTTP range seeking. Playing continuously.');
        window.setTimeout(() => setSeekNotice(null), 4500);
        lastSeekRef.current = { target: 0, at: 0 };
      }

      if (isPlayingRef.current && attachedVideo.paused) {
        attachedVideo.play().catch((err) => {
          if (err?.name === 'NotAllowedError') {
            attachedVideo.muted = true;
            setMuted(true);
            setAutoplayMutedNotice(true);
            attachedVideo.play().catch(() => {});
          }
        });
      }
    };

    const handlePlaying = () => {
      setIsLoading(false);
    };

    const handleTimeUpdate = () => {
      if (!attachedVideo) return;
      if (Number.isFinite(attachedVideo.currentTime)) {
        setLocalTime(attachedVideo.currentTime);
      }
      if (!attachedVideo.paused && attachedVideo.readyState >= 2) {
        setIsLoading(false);
        if (attachedVideo.currentTime > 3 && attachedVideo.videoWidth === 0) {
          setSeekNotice(
            'Audio is playing, but this browser cannot decode this video codec (e.g. HEVC/H.265). Try Edge/Safari or an H.264 stream.'
          );
        }
      }
    };

    const tryAttach = () => {
      const internal = playerRef.current?.getInternalPlayer?.();
      if (internal && typeof internal.addEventListener === 'function' && internal !== attachedVideo) {
        attachedVideo = internal;
        attachedVideo.addEventListener('seeked', handleSeekedOrCanPlay);
        attachedVideo.addEventListener('canplay', handleSeekedOrCanPlay);
        attachedVideo.addEventListener('playing', handlePlaying);
        attachedVideo.addEventListener('timeupdate', handleTimeUpdate);
        return true;
      }
      return false;
    };

    if (!tryAttach()) {
      const poll = window.setInterval(() => {
        if (tryAttach()) window.clearInterval(poll);
      }, 250);
      return () => {
        window.clearInterval(poll);
        if (attachedVideo) {
          attachedVideo.removeEventListener('seeked', handleSeekedOrCanPlay);
          attachedVideo.removeEventListener('canplay', handleSeekedOrCanPlay);
          attachedVideo.removeEventListener('playing', handlePlaying);
          attachedVideo.removeEventListener('timeupdate', handleTimeUpdate);
        }
      };
    }

    return () => {
      if (attachedVideo) {
        attachedVideo.removeEventListener('seeked', handleSeekedOrCanPlay);
        attachedVideo.removeEventListener('canplay', handleSeekedOrCanPlay);
        attachedVideo.removeEventListener('playing', handlePlaying);
        attachedVideo.removeEventListener('timeupdate', handleTimeUpdate);
      }
    };
  }, [playback.mediaUrl, isLocalDemo, isYouTube, activeScreenStream, playerRef]);

  // Ensure underlying <video> resumes if room state says isPlaying=true after a seek stall.
  useEffect(() => {
    if (isLocalDemo || activeScreenStream || !playback.isPlaying) return;
    const internal = playerRef.current?.getInternalPlayer?.();
    if (internal && typeof internal.play === 'function' && internal.paused && internal.readyState >= 2) {
      internal.play().catch((err) => {
        if (err?.name === 'NotAllowedError') {
          internal.muted = true;
          setMuted(true);
          setAutoplayMutedNotice(true);
          internal.play().catch(() => {});
        }
      });
    }
  }, [playback.isPlaying, playback.updatedAt, isLocalDemo, activeScreenStream, playerRef]);

  useEffect(() => {
    setLocalTime(playback.currentTime || 0);
    if (localDemoStateRef?.current) {
      localDemoStateRef.current.currentTime = playback.currentTime || 0;
    }
  }, [playback.currentTime, playback.updatedAt]);

  // Attach WebRTC MediaStream to <video> when screen share is active.
  useEffect(() => {
    if (screenVideoRef.current && activeScreenStream) {
      screenVideoRef.current.srcObject = activeScreenStream;
    }
  }, [activeScreenStream]);

  // YouTube IFrame API caps native playbackRate at 2.0x; when >2x (3x/5x) is selected,
  // run YouTube at 2.0x and advance seek smoothly to achieve true 3x/5x fast-forward.
  useEffect(() => {
    if (!isYouTube || !playback.isPlaying || effectiveSpeed <= 2) return undefined;
    const stepMs = 400;
    const extraSecPerTick = (effectiveSpeed - 2) * (stepMs / 1000);
    const timer = window.setInterval(() => {
      const player = playerRef.current;
      if (!player || typeof player.getCurrentTime !== 'function') return;
      const cur = player.getCurrentTime();
      const dur = player.getDuration?.() || duration || 0;
      if (typeof cur === 'number' && Number.isFinite(cur)) {
        const next = dur > 0 ? Math.min(dur - 0.5, cur + extraSecPerTick) : cur + extraSecPerTick;
        player.seekTo(next, 'seconds');
        setLocalTime(next);
        onProgress?.(next);
      }
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [isYouTube, playback.isPlaying, effectiveSpeed, duration, playerRef, onProgress]);

  // Apply native HLS / YouTube / HTML5 textTrack caption and quality updates when toggled.
  const applyQualityToPlayer = (nextQualityId) => {
    setQuality(nextQualityId);
    const player = playerRef.current;
    if (!player || isLocalDemo) return;

    const hls = player.getInternalPlayer?.('hls');
    if (hls && Array.isArray(hls.levels) && hls.levels.length > 0) {
      if (nextQualityId === 'auto') {
        hls.currentLevel = -1;
      } else {
        const idx = Number(nextQualityId.replace('hls_', ''));
        if (Number.isInteger(idx)) hls.currentLevel = idx;
      }
      return;
    }

    const internal = player.getInternalPlayer?.();
    if (isYouTube && internal?.setPlaybackQuality) {
      const preset = QUALITY_PRESETS.find((q) => q.id === nextQualityId);
      if (preset) {
        try {
          internal.setPlaybackQuality(preset.ytQuality);
        } catch {
          // Ignore if YouTube ignores explicit quality hint.
        }
      }
    }
  };

  const applyCaptionsToPlayer = (nextMode) => {
    setCaptionsMode(nextMode);
    const player = playerRef.current;
    if (!player || isLocalDemo) return;

    const internal = player.getInternalPlayer?.();
    if (isYouTube && internal) {
      try {
        if (nextMode === 'en') {
          internal.loadModule?.('captions');
          internal.setOption?.('captions', 'track', { languageCode: 'en' });
        } else {
          internal.unloadModule?.('captions');
        }
      } catch {
        // Ignore if video has no YouTube caption track.
      }
      return;
    }

    if (internal && internal.textTracks && internal.textTracks.length > 0) {
      for (let i = 0; i < internal.textTracks.length; i += 1) {
        internal.textTracks[i].mode = nextMode === 'en' && i === 0 ? 'showing' : 'hidden';
      }
    }
  };

  // Render deterministic starfield animation for offline-safe Outer Space Tour demo.
  useEffect(() => {
    if (!isLocalDemo || activeScreenStream) return undefined;

    let rafId = null;
    let lastTs = performance.now();

    const stars = Array.from({ length: 85 }, (_, idx) => ({
      x: ((idx * 137) % 1000) / 1000,
      y: ((idx * 293) % 1000) / 1000,
      size: (idx % 3) + 1,
      speed: 0.03 + (idx % 5) * 0.015
    }));

    const drawFrame = (now) => {
      const dt = Math.min(0.25, (now - lastTs) / 1000);
      lastTs = now;

      const demoState = localDemoStateRef.current;
      if (playback.isPlaying) {
        const nextT = demoState.currentTime + dt * (playback.playbackRate || 1);
        if (nextT >= DEMO_DURATION_SEC) {
          demoState.currentTime = DEMO_DURATION_SEC;
          setLocalTime(DEMO_DURATION_SEC);
          onProgress?.(DEMO_DURATION_SEC);
          onEnded?.();
          return;
        }
        demoState.currentTime = nextT;
        setLocalTime(nextT);
        onProgress?.(nextT);
      }

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        const w = canvas.width;
        const h = canvas.height;
        const t = demoState.currentTime;

        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#090f20');
        grad.addColorStop(0.55, '#111b36');
        grad.addColorStop(1, '#1a1436');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        for (const star of stars) {
          const sx = ((star.x + t * star.speed) % 1) * w;
          const sy = star.y * h;
          ctx.fillStyle = star.size > 2 ? 'rgba(34, 211, 238, 0.85)' : 'rgba(226, 232, 240, 0.72)';
          ctx.beginPath();
          ctx.arc(sx, sy, star.size * (w / 960), 0, Math.PI * 2);
          ctx.fill();
        }

        const scale = w / 960;
        const cx = w * 0.52 + Math.cos(t * 0.25) * 32 * scale;
        const cy = h * 0.48 + Math.sin(t * 0.25) * 18 * scale;
        const planetGrad = ctx.createRadialGradient(
          cx - 24 * scale,
          cy - 24 * scale,
          12 * scale,
          cx,
          cy,
          84 * scale
        );
        planetGrad.addColorStop(0, '#38bdf8');
        planetGrad.addColorStop(0.65, '#4338ca');
        planetGrad.addColorStop(1, '#0f172a');

        ctx.fillStyle = planetGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, 78 * scale, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
        ctx.lineWidth = 4 * scale;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 134 * scale, 34 * scale, -0.22, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
        ctx.font = `600 ${Math.round(18 * scale)}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillText(playback.mediaTitle || 'Outer Space Tour', 28 * scale, 40 * scale);

        ctx.fillStyle = 'rgba(148, 163, 184, 0.9)';
        ctx.font = `500 ${Math.round(13 * scale)}px "JetBrains Mono", monospace`;
        ctx.fillText(
          `${playback.isPlaying ? 'PLAYING' : 'PAUSED'}  |  ${t.toFixed(1)}s / ${DEMO_DURATION_SEC}s  |  ${effectiveSpeed}x`,
          28 * scale,
          64 * scale
        );
      }

      rafId = window.requestAnimationFrame(drawFrame);
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isLocalDemo, activeScreenStream, playback.isPlaying, playback.playbackRate, playback.mediaTitle, effectiveSpeed]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      await el.requestFullscreen?.().catch(() => {});
    } else {
      await document.exitFullscreen?.().catch(() => {});
    }
  };

  const handleStageSurfaceClick = () => {
    if (!canControl) {
      setLockNotice(true);
      window.setTimeout(() => setLockNotice(false), 1800);
      return;
    }
    onPlayPause();
  };

  const activeCaptionText = useMemo(() => {
    if (captionsMode === 'off') return '';
    const cues = captionsMode === 'custom' ? customCues : isLocalDemo ? OUTER_SPACE_CAPTIONS : [];
    const lookupTime = localTime - captionDelaySec;
    const matches = cues.filter((c) => lookupTime >= c.start && lookupTime <= c.end);
    return matches.map((m) => m.text).join('\n');
  }, [captionsMode, customCues, isLocalDemo, localTime, captionDelaySec]);

  const demoCanvasSize = DEMO_CANVAS_SIZES[quality] || DEMO_CANVAS_SIZES.auto;

  return (
    <section
      ref={containerRef}
      aria-label="Video player stage"
      onMouseEnter={() => setStageHovered(true)}
      onMouseLeave={() => setStageHovered(false)}
      className="relative rounded-xl border border-[#D9C5FF] bg-[#F2ECFF] shadow-lg flex flex-col"
    >
      <div className="relative aspect-video w-full overflow-hidden rounded-t-xl bg-[#120B24] select-none">
        {activeScreenStream ? (
          <div className="relative h-full w-full">
            <video
              ref={screenVideoRef}
              autoPlay
              playsInline
              muted={Boolean(localScreenStream)}
              className="h-full w-full object-contain bg-black"
            />
            <div className="absolute top-3 left-3 z-20 flex items-center gap-2 rounded-lg bg-slate-900/90 border border-cyan-500/40 px-3 py-1.5 text-xs font-medium text-cyan-200">
              <MonitorUp className="h-4 w-4 text-cyan-400" aria-hidden="true" />
              <span>Screen Share by {screenShare?.sharerName || 'Host'}</span>
              {localScreenStream && (
                <button
                  type="button"
                  onClick={onStopScreenShare}
                  className="ml-2 rounded bg-rose-600 px-2 py-0.5 text-white hover:bg-rose-500"
                >
                  Stop
                </button>
              )}
            </div>
          </div>
        ) : isLocalDemo ? (
          <canvas
            ref={canvasRef}
            width={demoCanvasSize.w}
            height={demoCanvasSize.h}
            className="h-full w-full object-cover"
            aria-label={`Interactive demo video: ${playback.mediaTitle}`}
          />
        ) : (
          /* Block native iframe/video clicks & third-party hover controls completely so our custom overlay & control bar own all interactions. */
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <ReactPlayer
              ref={playerRef}
              url={effectiveMediaUrl}
              playing={playback.isPlaying}
              volume={volume}
              muted={muted}
              playbackRate={isYouTube ? Math.min(2, effectiveSpeed) : effectiveSpeed}
              progressInterval={150}
              width="100%"
              height="100%"
              controls={false}
              config={{
                youtube: {
                  playerVars: {
                    controls: 0,
                    disablekb: 1,
                    modestbranding: 1,
                    rel: 0,
                    iv_load_policy: 3,
                    fs: 0,
                    playsinline: 1,
                    cc_load_policy: captionsMode === 'en' ? 1 : 0,
                    origin: typeof window !== 'undefined' ? window.location.origin : undefined
                  }
                },
                twitch: {
                  options: {
                    controls: false
                  }
                },
                file: {
                  forceHLS: mediaFormat === 'hls',
                  attributes: {
                    playsInline: true,
                    controlsList: 'nodownload nofullscreen noremoteplayback'
                  }
                }
              }}
              onReady={() => {
                setIsLoading(false);
                setMediaError(null);
                if (playback.currentTime > 1 && playerRef.current?.seekTo) {
                  let initialTarget = playback.currentTime;
                  let canInitialSeek = true;
                  if (
                    shouldUseProxy &&
                    proxyStatus &&
                    !proxyStatus.upstreamSupportsRanges &&
                    proxyStatus.status === 'downloading' &&
                    proxyStatus.totalBytes > 0 &&
                    duration > 0
                  ) {
                    const cachedSec = (proxyStatus.bytesDownloaded / proxyStatus.totalBytes) * duration;
                    initialTarget = Math.min(initialTarget, Math.max(0, Math.floor(cachedSec - 1)));
                  } else if (!shouldUseProxy && !isYouTube) {
                    const internal = playerRef.current?.getInternalPlayer?.();
                    if (!internal?.seekable || internal.seekable.length === 0) {
                      canInitialSeek = false;
                    }
                  }
                  if (canInitialSeek && initialTarget > 1) {
                    playerRef.current.seekTo(initialTarget, 'seconds', Boolean(playback.isPlaying));
                  }
                }
                const hls = playerRef.current?.getInternalPlayer?.('hls');
                if (hls && Array.isArray(hls.levels) && hls.levels.length > 0) {
                  const mapped = [
                    { id: 'auto', label: 'Auto' },
                    ...hls.levels
                      .map((lvl, idx) => ({
                        id: `hls_${idx}`,
                        label: lvl.height ? `${lvl.height}p` : `Level ${idx + 1}`
                      }))
                      .reverse()
                  ];
                  setHlsQualityOptions(mapped);
                }
              }}
              onSeek={() => {
                setIsLoading(false);
                const internal = playerRef.current?.getInternalPlayer?.();
                if (isPlayingRef.current && internal && typeof internal.play === 'function' && internal.paused) {
                  internal.play().catch((err) => {
                    if (err?.name === 'NotAllowedError') {
                      internal.muted = true;
                      setMuted(true);
                      setAutoplayMutedNotice(true);
                      internal.play().catch(() => {});
                    }
                  });
                }
              }}
              onBuffer={() => {
                if (isPlayingRef.current) setIsLoading(true);
              }}
              onBufferEnd={() => setIsLoading(false)}
              onDuration={(d) => {
                if (Number.isFinite(d) && d > 0) {
                  setDuration(d);
                  onDuration?.(d);
                }
              }}
              onProgress={({ playedSeconds }) => {
                setIsLoading(false);
                setLocalTime(playedSeconds);
                onProgress?.(playedSeconds);
              }}
              onEnded={onEnded}
              onError={(err) => {
                const errMsg = String(err?.name || err?.message || err || '');
                if (err?.name === 'NotAllowedError' || errMsg.includes('NotAllowedError') || errMsg.includes('interact')) {
                  // Browser blocked unmuted autoplay before user interaction: mute and play immediately!
                  setIsLoading(false);
                  setMuted(true);
                  setAutoplayMutedNotice(true);
                  const internal = playerRef.current?.getInternalPlayer?.();
                  if (internal && typeof internal.play === 'function') {
                    internal.muted = true;
                    internal.play().catch(() => {});
                  }
                  return;
                }
                if (shouldUseProxy) {
                  setProxyDisabledForUrl(playback.mediaUrl);
                  setIsLoading(true);
                  return;
                }
                setIsLoading(false);
                setMediaError(
                  'Unable to load this media stream. Check network access or switch to the offline-ready Space Tour demo.'
                );
              }}
            />
          </div>
        )}

        {/* Custom Interactive Overlay Layer (owns clicks, HUD, center play button, captions) */}
        {!activeScreenStream && !mediaError && (
          <div
            data-testid="custom-player-overlay"
            onClick={handleStageSurfaceClick}
            onDoubleClick={handleToggleFullscreen}
            className="absolute inset-0 z-10 flex flex-col justify-between p-3 sm:p-4"
          >
            {/* Top Custom HUD */}
            <div
              className={`flex flex-wrap items-center justify-between gap-2 transition-opacity duration-200 ${
                stageHovered || !playback.isPlaying || effectiveSpeed > 1 || captionsMode !== 'off'
                  ? 'opacity-100'
                  : 'opacity-0'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF]/90 px-3 py-1.5 backdrop-blur-sm">
                <span className="rounded bg-[#E6D9FF] px-1.5 py-0.5 font-mono text-[11px] font-semibold uppercase text-[#1A1033]">
                  {mediaFormat}
                </span>
                <span className="max-w-[200px] sm:max-w-xs truncate text-xs font-semibold text-[#1A1033]">
                  {playback.mediaTitle || 'Co-Watch Stream'}
                </span>
                <span className="font-mono text-[11px] text-[#463370] border-l border-[#D9C5FF] pl-2">
                  {qualityOptions.find((q) => q.id === quality)?.label || quality}
                </span>
                {effectiveSpeed !== 1 && (
                  <span className="inline-flex items-center gap-1 rounded bg-[#B79AFF] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#1A1033]">
                    <FastForward className="h-3 w-3" aria-hidden="true" />
                    {effectiveSpeed}x
                  </span>
                )}
                {captionsMode !== 'off' && (
                  <span className="inline-flex items-center gap-1 rounded bg-[#E6D9FF] px-1.5 py-0.5 font-mono text-[11px] text-[#1A1033]">
                    <Captions className="h-3 w-3 text-[#5B3EA8]" aria-hidden="true" />
                    CC
                  </span>
                )}
                {shouldUseProxy && (
                  <span
                    data-testid="seek-cache-badge"
                    className="inline-flex items-center gap-1 rounded bg-[#E6D9FF] border border-[#C9AEFF] px-1.5 py-0.5 font-mono text-[11px] text-[#1A1033]"
                  >
                    {proxyStatus?.upstreamSupportsRanges
                      ? 'Seek Proxy'
                      : proxyStatus?.status === 'complete'
                      ? 'Cached 100%'
                      : `Caching ${proxyStatus?.percent || 0}%`}
                  </span>
                )}
              </div>

              {lockNotice && (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#B79AFF] bg-[#FAF7FF]/95 px-3 py-1.5 text-xs font-medium text-[#1A1033]">
                  <Lock className="h-3.5 w-3.5 text-[#5B3EA8]" aria-hidden="true" />
                  <span>Host Controls Active</span>
                </div>
              )}
              {seekNotice && (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#C9AEFF] bg-[#FAF7FF]/95 px-3 py-1.5 text-xs font-medium text-[#1A1033]">
                  <span>{seekNotice}</span>
                </div>
              )}
              {autoplayMutedNotice && muted && (
                <button
                  type="button"
                  data-testid="autoplay-unmute-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMuted(false);
                    setAutoplayMutedNotice(false);
                    const internal = playerRef.current?.getInternalPlayer?.();
                    if (internal) {
                      internal.muted = false;
                      if (playback.isPlaying && internal.paused) {
                        internal.play?.().catch(() => {});
                      }
                    }
                  }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#B79AFF] bg-[#B79AFF] px-3 py-1.5 text-xs font-semibold text-[#1A1033] shadow-lg hover:bg-[#C9AEFF]"
                >
                  <span>Muted by browser autoplay. Click to Unmute</span>
                </button>
              )}
            </div>

            {/* Center Paused Overlay */}
            {!playback.isPlaying && !isLoading && (
              <div className="flex items-center justify-center">
                {canControl ? (
                  <button
                    type="button"
                    aria-label="Play stream from overlay"
                    data-testid="overlay-play-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlayPause();
                    }}
                    className="inline-flex h-16 w-16 items-center justify-center rounded-full border border-[#D9C5FF] bg-[#FAF7FF]/95 text-[#5B3EA8] shadow-2xl transition hover:scale-105 hover:bg-[#B79AFF] hover:text-[#1A1033]"
                  >
                    <Play className="h-7 w-7 fill-current ml-0.5" aria-hidden="true" />
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-[#D9C5FF] bg-[#FAF7FF]/95 px-4 py-2 text-xs font-medium text-[#1A1033]">
                    <Lock className="h-4 w-4 text-[#5B3EA8]" aria-hidden="true" />
                    <span>Paused by Host</span>
                  </div>
                )}
              </div>
            )}

            {/* Custom Captions Overlay */}
            <div className="flex justify-center pb-1">
              {activeCaptionText && (
                <p
                  data-testid="custom-caption-text"
                  className="max-w-2xl whitespace-pre-line rounded-lg bg-[#120B24]/85 px-3.5 py-1.5 text-center text-sm sm:text-base font-medium text-white shadow-lg"
                >
                  {activeCaptionText}
                </p>
              )}
            </div>
          </div>
        )}

        {screenShare?.active && !activeScreenStream && (
          <div className="absolute inset-x-4 top-4 z-20 flex items-center justify-between rounded-lg border border-[#D9C5FF] bg-[#FAF7FF]/95 px-3 py-2 text-xs text-[#1A1033]">
            <span>
              {screenShare.sharerName} started screen sharing. Waiting for WebRTC stream handshake.
            </span>
          </div>
        )}

        {isLoading && !mediaError && !activeScreenStream && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#120B24]/55">
            <div className="flex items-center gap-2.5 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-4 py-2.5 text-sm text-[#1A1033] shadow-lg">
              <RefreshCw className="h-4 w-4 animate-spin text-[#5B3EA8]" aria-hidden="true" />
              <span>Loading media stream...</span>
            </div>
          </div>
        )}

        {mediaError && (
          <div
            role="alert"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#120B24]/90 p-6 text-center"
          >
            <AlertTriangle className="h-9 w-9 text-[#C9AEFF] mb-3" aria-hidden="true" />
            <p className="max-w-md text-sm text-[#FAF7FF]">{mediaError}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMediaError(null);
                  setIsLoading(true);
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#D9C5FF] bg-[#F2ECFF] px-4 text-sm font-medium text-[#1A1033] hover:bg-[#E6D9FF]"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Retry Stream
              </button>
              {canControl && (
                <button
                  type="button"
                  onClick={onSwitchToOfflineDemo}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#B79AFF] px-4 text-sm font-semibold text-[#1A1033] hover:bg-[#C9AEFF]"
                >
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  Load Offline Space Tour Demo
                </button>
              )}
            </div>
          </div>
        )}

        <FloatingReactions reactions={reactions} />
      </div>

      <CustomPlayerControls
        isPlaying={playback.isPlaying}
        currentTime={localTime}
        duration={duration}
        volume={volume}
        muted={muted}
        playbackRate={effectiveSpeed}
        quality={quality}
        qualityOptions={qualityOptions}
        captionsMode={captionsMode}
        customCaptionsName={customCaptionsName}
        captionDelaySec={captionDelaySec}
        canControl={canControl}
        hostControlsOnly={hostControlsOnly}
        isHost={isHost}
        isFullscreen={isFullscreen}
        lastDriftInfo={lastDriftInfo}
        onTogglePlay={onPlayPause}
        onSeek={(sec) => {
          let targetSec = sec;
          lastSeekRef.current = { target: sec, at: Date.now() };
          if (!isLocalDemo && !isYouTube) {
            if (
              shouldUseProxy &&
              proxyStatus &&
              !proxyStatus.upstreamSupportsRanges &&
              proxyStatus.status === 'downloading' &&
              proxyStatus.totalBytes > 0 &&
              duration > 0
            ) {
              const cachedSec = (proxyStatus.bytesDownloaded / proxyStatus.totalBytes) * duration;
              if (targetSec > cachedSec - 1.5) {
                targetSec = Math.max(0, Math.floor(cachedSec - 2));
                setSeekNotice(
                  `Cached ${proxyStatus.percent}% (${formatTime(cachedSec)}) so far. Jumped to cached edge.`
                );
                window.setTimeout(() => setSeekNotice(null), 4000);
              }
            } else if (!shouldUseProxy) {
              const internal = playerRef.current?.getInternalPlayer?.();
              if (internal && internal.seekable) {
                const maxSeekable =
                  internal.seekable.length > 0
                    ? internal.seekable.end(internal.seekable.length - 1)
                    : 0;
                if ((internal.seekable.length === 0 || (duration > 10 && maxSeekable < 1)) && sec > 2) {
                  if (isExternalHttpStream && proxyDisabledForUrl !== playback.mediaUrl) {
                    setProxyForcedForUrl(playback.mediaUrl);
                    setSeekNotice('Enabling local seek-cache proxy so this stream supports seeking...');
                    window.setTimeout(() => setSeekNotice(null), 4500);
                    return;
                  }
                  setSeekNotice('This stream host does not support HTTP range seeking. Playing continuously.');
                  window.setTimeout(() => setSeekNotice(null), 4500);
                  return;
                }
              }
            }
          }
          setLocalTime(targetSec);
          onSeek(targetSec);
        }}
        onVolumeChange={(val) => {
          setVolume(val);
          if (val > 0 && muted) setMuted(false);
        }}
        onToggleMute={() =>
          setMuted((prev) => {
            const next = !prev;
            if (!next) setAutoplayMutedNotice(false);
            return next;
          })
        }
        onRateChange={onRateChange}
        onQualityChange={applyQualityToPlayer}
        onCaptionsChange={applyCaptionsToPlayer}
        onUploadCaptions={(rawText, filename) => {
          const parsed = parseSubtitleFile(rawText);
          setCustomCues(parsed);
          setCustomCaptionsName(filename);
          setCaptionDelaySec(0);
          setCaptionsMode('custom');
        }}
        onAdjustCaptionDelay={(nextDelay) => setCaptionDelaySec(Number(nextDelay.toFixed(1)))}
        onManualSync={onManualSync}
        onToggleFullscreen={handleToggleFullscreen}
      />
    </section>
  );
}
