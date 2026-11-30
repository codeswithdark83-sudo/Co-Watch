import React, { useRef, useState } from 'react';
import { Plus, ThumbsUp, Play, Trash2, ListVideo, Film, Upload } from 'lucide-react';
import {
  SAMPLE_STREAMS,
  deriveTitleFromUrl,
  isValidMediaUrl
} from '../utils/mediaHelpers';

export default function PlaylistQueue({
  queue,
  canControl,
  selfUserId,
  onAddQueue,
  onPlayDirect,
  onUpvote,
  onPlayNow,
  onRemove
}) {
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [formError, setFormError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef(null);

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    setIsUploading(true);
    try {
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers: {
          'Content-Type': file.type || 'application/octet-stream',
          'X-File-Name': file.name
        },
        body: file
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Video upload failed.');
      await onAddQueue({ url: payload.url, title: payload.title });
    } catch (err) {
      setFormError(err.message || 'Could not upload local video.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError(null);
    const trimmed = urlInput.trim();
    if (!isValidMediaUrl(trimmed)) {
      setFormError('Enter a valid http(s) media link for YouTube, Twitch, HLS (.m3u8), or MP4.');
      return;
    }

    setIsSubmitting(true);
    const title = titleInput.trim() || deriveTitleFromUrl(trimmed);
    const res = await onAddQueue({ url: trimmed, title });
    setIsSubmitting(false);

    if (res && res.ok === false) {
      setFormError(res.error || 'Could not add video to queue.');
      return;
    }
    setUrlInput('');
    setTitleInput('');
  };

  return (
    <section
      aria-labelledby="playlist-heading"
      className="rounded-xl border border-[#D9C5FF] bg-[#F2ECFF] p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2">
          <ListVideo className="h-5 w-5 text-[#5B3EA8]" aria-hidden="true" />
          <h2 id="playlist-heading" className="text-base sm:text-lg font-semibold text-[#1A1033]">
            Playlist & Up Next
          </h2>
          <span className="rounded-md bg-[#E6D9FF] border border-[#D9C5FF] px-2 py-0.5 text-xs font-mono text-[#1A1033]">
            {queue.length} queued
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {SAMPLE_STREAMS.map((preset) => (
            <button
              key={preset.url}
              type="button"
              disabled={!canControl}
              onClick={() => onPlayDirect({ mediaUrl: preset.url, mediaTitle: preset.title })}
              className="min-h-[36px] rounded-md border border-[#D9C5FF] bg-[#FAF7FF] px-2.5 py-1 text-xs font-medium text-[#1A1033] transition hover:border-[#B79AFF] hover:bg-[#E6D9FF] disabled:opacity-50"
            >
              {preset.badge}
            </button>
          ))}
          <input
            ref={fileInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
            onChange={handleFileUpload}
            className="hidden"
            aria-label="Upload MP4 video file"
          />
          <button
            type="button"
            disabled={!canControl || isUploading}
            onClick={() => fileInputRef.current?.click()}
            data-testid="upload-mp4-btn"
            className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-[#C9AEFF] bg-[#E6D9FF] px-2.5 py-1 text-xs font-semibold text-[#1A1033] transition hover:bg-[#D9C5FF] disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5 text-[#5B3EA8]" aria-hidden="true" />
            <span>{isUploading ? 'Uploading...' : 'Upload MP4'}</span>
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-12 mb-4">
        <div className="sm:col-span-6">
          <label htmlFor="queue-url-input" className="block text-xs font-medium text-[#463370] mb-1">
            Video URL (YouTube, Twitch, .m3u8, .mp4)
          </label>
          <input
            id="queue-url-input"
            type="text"
            value={urlInput}
            disabled={!canControl || isSubmitting}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://example.com/stream.m3u8"
            className="min-h-[44px] w-full rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-3 text-sm text-[#1A1033] placeholder:text-[#463370]/70 disabled:opacity-60"
          />
        </div>

        <div className="sm:col-span-4">
          <label htmlFor="queue-title-input" className="block text-xs font-medium text-[#463370] mb-1">
            Display Title (optional)
          </label>
          <input
            id="queue-title-input"
            type="text"
            value={titleInput}
            disabled={!canControl || isSubmitting}
            onChange={(e) => setTitleInput(e.target.value)}
            placeholder="Custom episode title"
            className="min-h-[44px] w-full rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-3 text-sm text-[#1A1033] placeholder:text-[#463370]/70 disabled:opacity-60"
          />
        </div>

        <div className="sm:col-span-2 flex items-end">
          <button
            type="submit"
            disabled={!canControl || isSubmitting}
            data-testid="add-queue-btn"
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#B79AFF] px-3 text-sm font-semibold text-[#1A1033] transition hover:bg-[#C9AEFF] disabled:bg-[#E6D9FF] disabled:text-[#463370]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{isSubmitting ? 'Adding...' : 'Queue'}</span>
          </button>
        </div>
      </form>

      {formError && (
        <p role="alert" className="mb-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900">
          {formError}
        </p>
      )}

      {!canControl && (
        <p className="mb-3 text-xs text-[#463370]">
          Host Controls Active: ask the room host to queue or switch videos. You can still upvote items below.
        </p>
      )}

      {queue.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#C9AEFF] bg-[#FAF7FF] px-4 py-8 text-center"
          data-testid="empty-queue-state"
        >
          <Film className="h-7 w-7 text-[#5B3EA8] mb-2" aria-hidden="true" />
          <p className="text-sm font-medium text-[#1A1033]">No videos queued next</p>
          <p className="mt-1 text-xs text-[#463370]">
            Add a YouTube, Twitch, HLS, or MP4 link above to play automatically after the current stream.
          </p>
        </div>
      ) : (
        <ul className="space-y-2.5" data-testid="queue-list">
          {queue.map((item, idx) => {
            const hasUpvoted = (item.upvotedBy || []).includes(selfUserId);
            return (
              <li
                key={item.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#5B3EA8]">#{idx + 1}</span>
                    <span className="rounded bg-[#E6D9FF] px-1.5 py-0.5 font-mono text-[11px] uppercase text-[#1A1033]">
                      {item.mediaType || 'stream'}
                    </span>
                    <span className="truncate text-sm font-medium text-[#1A1033]">
                      {item.title}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-[#463370]">
                    Added by {item.addedBy || 'Viewer'}
                  </p>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => onUpvote(item.id)}
                    aria-pressed={hasUpvoted}
                    aria-label={`Upvote ${item.title}, current votes ${item.upvotes || 0}`}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition ${
                      hasUpvoted
                        ? 'border-[#B79AFF] bg-[#B79AFF] text-[#1A1033]'
                        : 'border-[#D9C5FF] bg-[#F2ECFF] text-[#1A1033] hover:bg-[#E6D9FF]'
                    }`}
                  >
                    <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="font-mono">{item.upvotes || 0}</span>
                  </button>

                  {canControl && (
                    <>
                      <button
                        type="button"
                        onClick={() => onPlayNow(item.id)}
                        aria-label={`Play ${item.title} now`}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-[#E6D9FF] border border-[#C9AEFF] px-3 text-xs font-medium text-[#1A1033] transition hover:bg-[#D9C5FF]"
                      >
                        <Play className="h-3.5 w-3.5 fill-current text-[#5B3EA8]" aria-hidden="true" />
                        <span>Play</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemove(item.id)}
                        aria-label={`Remove ${item.title} from queue`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#D9C5FF] bg-[#F2ECFF] text-[#463370] transition hover:border-rose-400 hover:text-rose-700"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
