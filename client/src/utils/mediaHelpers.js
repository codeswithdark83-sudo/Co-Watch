export const SAMPLE_STREAMS = [
  {
    title: 'Outer Space Tour (Offline Demo)',
    url: 'local://outer-space-tour',
    badge: 'Local Demo'
  },
  {
    title: 'Big Buck Bunny (Direct MP4)',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
    badge: 'MP4'
  },
  {
    title: 'Mux Test Stream (HLS .m3u8)',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    badge: 'HLS'
  },
  {
    title: 'NASA Earth Live (YouTube)',
    url: 'https://www.youtube.com/watch?v=xRPjKQtRXR8',
    badge: 'YouTube'
  }
];

export function detectMediaFormat(url) {
  const value = String(url || '').trim().toLowerCase();
  if (!value) return 'unknown';
  if (value.startsWith('local://')) return 'local-demo';
  if (value.includes('youtube.com') || value.includes('youtu.be')) return 'youtube';
  if (value.includes('twitch.tv')) return 'twitch';
  if (value.includes('.m3u8')) return 'hls';
  if (value.includes('.mp4') || value.includes('.webm') || value.includes('.mov')) return 'mp4';
  return 'stream';
}

export function formatTime(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${mins}:${pad(secs)}`;
}

export function isValidMediaUrl(rawUrl) {
  const value = String(rawUrl || '').trim();
  if (!value) return false;
  if (value.startsWith('local://') || value.startsWith('/uploads/')) return true;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const PLAYBACK_SPEEDS = [0.5, 1, 1.25, 1.5, 2, 3, 5];

export const QUALITY_PRESETS = [
  { id: 'auto', label: 'Auto', height: null, ytQuality: 'default' },
  { id: '1080p', label: '1080p', height: 1080, ytQuality: 'hd1080' },
  { id: '720p', label: '720p', height: 720, ytQuality: 'hd720' },
  { id: '480p', label: '480p', height: 480, ytQuality: 'large' },
  { id: '360p', label: '360p', height: 360, ytQuality: 'medium' }
];

export const OUTER_SPACE_CAPTIONS = [
  { start: 0, end: 8, text: 'Initializing orbital telemetry feed for Outer Space Tour.' },
  { start: 8, end: 18, text: 'Passing the outer ring belt. Synchronized playback clock active.' },
  { start: 18, end: 30, text: 'Entering deep nebula sector. Use 5x speed or quality controls anytime.' },
  { start: 30, end: 60, text: 'Cruising past exoplanet horizon at steady orbital velocity.' },
  { start: 60, end: 120, text: 'Approaching relay station. Up next items will auto-play on completion.' }
];

function parseTimestampToSec(raw) {
  const cleaned = String(raw || '').trim().replace(',', '.');
  const parts = cleaned.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

export function parseSubtitleFile(rawText) {
  const normalized = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/^WEBVTT[^\n]*\n+/, '');

  const blocks = normalized.split(/\n[ \t]*\n+/);
  const timeLineRe =
    /((?:\d{1,2}:)?\d{1,2}:\d{1,2}(?:[.,]\d{1,3})?)\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{1,2}(?:[.,]\d{1,3})?)/;

  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) continue;
    const timeIdx = lines.findIndex((l) => timeLineRe.test(l));
    if (timeIdx < 0) continue;
    const match = lines[timeIdx].match(timeLineRe);
    if (!match) continue;
    const start = parseTimestampToSec(match[1]);
    const end = parseTimestampToSec(match[2]);
    const text = lines
      .slice(timeIdx + 1)
      .join('\n')
      .replace(/\{\\[^}]+\}/g, '')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (!text || end <= start) continue;
    cues.push({ start, end, text });
  }
  cues.sort((a, b) => a.start - b.start);
  return cues;
}

export function deriveTitleFromUrl(url) {
  if (!url) return 'Untitled Stream';
  if (url === 'local://outer-space-tour') return 'Outer Space Tour (Offline Demo)';
  try {
    const parsed = new URL(url);
    const tail = parsed.pathname.split('/').filter(Boolean).pop();
    if (tail && tail.length > 2) {
      return decodeURIComponent(tail.replace(/\.(mp4|m3u8|webm|mov)$/i, '').replace(/[-_]+/g, ' '));
    }
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return url.slice(0, 60);
  }
}
