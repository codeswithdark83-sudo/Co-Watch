import React, { useEffect, useRef, useState } from 'react';
import EmojiPicker, { EmojiStyle, Theme } from 'emoji-picker-react';
import {
  MessageSquare,
  Users,
  Send,
  X,
  Shield,
  Crown,
  Lock,
  Unlock,
  Pencil,
  Check,
  Smile,
  SmilePlus
} from 'lucide-react';

const REACTION_CHOICES = [
  { emoji: '❤️', label: 'Send heart reaction' },
  { emoji: '🔥', label: 'Send fire reaction' },
  { emoji: '😂', label: 'Send laugh reaction' },
  { emoji: '👏', label: 'Send applause reaction' },
  { emoji: '🚀', label: 'Send rocket reaction' }
];

function formatMsgTime(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export default function SocialSidebar({
  isOpenMobile,
  onCloseMobile,
  messages,
  participants,
  self,
  isHost,
  hostControlsOnly,
  onSendMessage,
  onSendReaction,
  onToggleHostControls,
  onSetRole,
  onRenameSelf
}) {
  const [activeTab, setActiveTab] = useState('chat');
  const [draft, setDraft] = useState('');
  const [chatError, setChatError] = useState(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [renameError, setRenameError] = useState(null);
  const [pickerTarget, setPickerTarget] = useState(null); // 'reaction' | 'chat' | null
  const endRef = useRef(null);
  const chatInputRef = useRef(null);
  const pickerWrapRef = useRef(null);

  useEffect(() => {
    if (!pickerTarget) return undefined;
    const onDocMouseDown = (e) => {
      if (pickerWrapRef.current && !pickerWrapRef.current.contains(e.target)) {
        setPickerTarget(null);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setPickerTarget(null);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pickerTarget]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeTab]);

  useEffect(() => {
    if (!isOpenMobile) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpenMobile, onCloseMobile]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setChatError(null);
    const trimmed = draft.trim();
    if (!trimmed) return;
    const res = await onSendMessage(trimmed);
    if (res && res.ok === false) {
      setChatError(res.error || 'Failed to send message.');
      return;
    }
    setDraft('');
  };

  const handleStartRename = () => {
    setNameDraft(self?.username || '');
    setRenameError(null);
    setEditingName(true);
  };

  const handleRenameSubmit = async (e) => {
    e.preventDefault();
    const cleaned = nameDraft.trim();
    if (!cleaned) {
      setRenameError('Enter a display name.');
      return;
    }
    const res = await onRenameSelf?.(cleaned);
    if (res && res.ok === false) {
      setRenameError(res.error || 'Could not update name.');
      return;
    }
    setEditingName(false);
    setRenameError(null);
  };

  const handlePickEmoji = (emojiData) => {
    const emoji = emojiData?.emoji;
    if (!emoji) return;
    if (pickerTarget === 'reaction') {
      onSendReaction(emoji);
      setPickerTarget(null);
      return;
    }
    const input = chatInputRef.current;
    if (input && typeof input.selectionStart === 'number') {
      const start = input.selectionStart;
      const end = input.selectionEnd ?? start;
      setDraft((prev) => prev.slice(0, start) + emoji + prev.slice(end));
      window.requestAnimationFrame(() => {
        input.focus();
        const cursor = start + emoji.length;
        input.setSelectionRange(cursor, cursor);
      });
    } else {
      setDraft((prev) => prev + emoji);
    }
    setPickerTarget(null);
  };

  const panelContent = (
    <div
      ref={pickerWrapRef}
      className="relative flex h-full flex-col rounded-xl border border-[#D9C5FF] bg-[#F2ECFF]/95 backdrop-blur-md shadow-xl overflow-hidden"
    >
      {/* Floating Header */}
      <div className="border-b border-[#D9C5FF] bg-[#E6D9FF]/80 px-3 pt-3 pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <div role="tablist" aria-label="Room social panels" className="flex items-center gap-1.5">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'chat'}
              data-testid="tab-chat"
              onClick={() => setActiveTab('chat')}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition ${
                activeTab === 'chat'
                  ? 'bg-[#B79AFF] text-[#1A1033] font-semibold'
                  : 'bg-[#FAF7FF] text-[#1A1033] hover:bg-[#D9C5FF]'
              }`}
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              <span>Chat</span>
              <span className="ml-0.5 font-mono text-xs opacity-80">{messages.length}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'participants'}
              data-testid="tab-participants"
              onClick={() => setActiveTab('participants')}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium transition ${
                activeTab === 'participants'
                  ? 'bg-[#B79AFF] text-[#1A1033] font-semibold'
                  : 'bg-[#FAF7FF] text-[#1A1033] hover:bg-[#D9C5FF]'
              }`}
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              <span>People</span>
              <span className="ml-0.5 font-mono text-xs opacity-80">{participants.length}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close social drawer"
            className="lg:hidden inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] text-[#1A1033] hover:bg-[#D9C5FF]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Live Micro-Emoji Reactions Bar */}
        <div className="mt-2.5 flex items-center justify-between gap-1 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-2 py-1">
          <span className="text-xs font-medium text-[#463370] pl-1">React</span>
          <div className="flex items-center gap-1">
            {REACTION_CHOICES.map((rx) => (
              <button
                key={rx.emoji}
                type="button"
                aria-label={rx.label}
                data-testid={`reaction-btn-${rx.emoji}`}
                onClick={() => onSendReaction(rx.emoji)}
                className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-lg transition hover:bg-[#E6D9FF] active:scale-110"
              >
                <span aria-hidden="true">{rx.emoji}</span>
              </button>
            ))}
            <button
              type="button"
              aria-label="Open full emoji reaction picker"
              aria-expanded={pickerTarget === 'reaction'}
              data-testid="reaction-emoji-picker-btn"
              onClick={() =>
                setPickerTarget((prev) => (prev === 'reaction' ? null : 'reaction'))
              }
              className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md border transition ${
                pickerTarget === 'reaction'
                  ? 'border-[#B79AFF] bg-[#B79AFF] text-[#1A1033]'
                  : 'border-[#D9C5FF] bg-[#F2ECFF] text-[#1A1033] hover:bg-[#E6D9FF]'
              }`}
            >
              <SmilePlus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {pickerTarget && (
        <div
          data-testid="emoji-picker-popover"
          className={`absolute inset-x-2 z-40 rounded-xl border border-[#D9C5FF] bg-[#FAF7FF] p-2 shadow-2xl ${
            pickerTarget === 'chat' ? 'bottom-[74px]' : 'top-[116px]'
          }`}
        >
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="text-xs font-medium text-[#463370]">
              {pickerTarget === 'reaction' ? 'Pick any reaction emoji' : 'Insert emoji into chat'}
            </span>
            <button
              type="button"
              onClick={() => setPickerTarget(null)}
              aria-label="Close emoji picker"
              className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded text-[#463370] hover:bg-[#E6D9FF] hover:text-[#1A1033]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <EmojiPicker
            theme={Theme.LIGHT}
            emojiStyle={EmojiStyle.NATIVE}
            lazyLoadEmojis
            previewConfig={{ showPreview: false }}
            skinTonesDisabled={false}
            width="100%"
            height={300}
            onEmojiClick={handlePickEmoji}
          />
        </div>
      )}

      {activeTab === 'chat' ? (
        <>
          <div
            className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5 min-h-[260px]"
            data-testid="chat-messages-list"
          >
            {messages.length === 0 ? (
              <div className="flex h-full min-h-[200px] flex-col items-center justify-center text-center px-4">
                <MessageSquare className="h-7 w-7 text-[#5B3EA8] mb-2" aria-hidden="true" />
                <p className="text-sm font-medium text-[#1A1033]">No messages yet</p>
                <p className="mt-1 text-xs text-[#463370]">
                  Send a message below to chat with everyone watching in this room.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isSelf = self?.socketId && msg.socketId === self.socketId;
                return (
                  <div
                    key={msg.id}
                    className={`rounded-xl border px-3 py-2 backdrop-blur-sm ${
                      isSelf
                        ? 'ml-4 border-[#B79AFF] bg-[#E6D9FF]'
                        : 'mr-2 border-[#D9C5FF] bg-[#FAF7FF]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate text-xs font-semibold text-[#1A1033]">
                          {msg.username}
                        </span>
                        {msg.role === 'Host' && (
                          <span className="rounded bg-[#5B3EA8] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-white">
                            Host
                          </span>
                        )}
                        {msg.role === 'Mod' && (
                          <span className="rounded bg-[#B79AFF] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#1A1033]">
                            Mod
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[11px] text-[#463370] shrink-0">
                        {formatMsgTime(msg.timestamp)}
                      </span>
                    </div>
                    <p className="text-sm text-[#1A1033] break-words leading-snug">{msg.text}</p>
                  </div>
                );
              })
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            className="border-t border-[#D9C5FF] bg-[#E6D9FF]/75 p-3"
          >
            {chatError && (
              <p role="alert" className="mb-2 text-xs text-rose-800">
                {chatError}
              </p>
            )}
            <label htmlFor="chat-message-input" className="sr-only">
              Chat message
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Open emoji picker for chat"
                aria-expanded={pickerTarget === 'chat'}
                data-testid="chat-emoji-picker-btn"
                onClick={() =>
                  setPickerTarget((prev) => (prev === 'chat' ? null : 'chat'))
                }
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border transition ${
                  pickerTarget === 'chat'
                    ? 'border-[#B79AFF] bg-[#B79AFF] text-[#1A1033]'
                    : 'border-[#D9C5FF] bg-[#FAF7FF] text-[#1A1033] hover:bg-[#D9C5FF]'
                }`}
              >
                <Smile className="h-5 w-5 text-[#5B3EA8]" aria-hidden="true" />
              </button>
              <input
                ref={chatInputRef}
                id="chat-message-input"
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Write a message..."
                data-testid="chat-input"
                className="min-h-[44px] flex-1 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-3 text-sm text-[#1A1033] placeholder:text-[#463370]/70"
              />
              <button
                type="submit"
                aria-label="Send message"
                data-testid="chat-send-btn"
                disabled={!draft.trim()}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-[#B79AFF] text-[#1A1033] transition hover:bg-[#C9AEFF] disabled:bg-[#E6D9FF] disabled:text-[#463370]"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>
        </>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 space-y-3" data-testid="participants-panel">
          {/* Host Controls Toggle Card */}
          <div className="rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {hostControlsOnly ? (
                  <Lock className="h-4 w-4 text-[#5B3EA8]" aria-hidden="true" />
                ) : (
                  <Unlock className="h-4 w-4 text-[#5B3EA8]" aria-hidden="true" />
                )}
                <div>
                  <p className="text-sm font-medium text-[#1A1033]">Host Controls</p>
                  <p className="text-xs text-[#463370]">
                    {hostControlsOnly
                      ? 'Only the host can play, pause, seek, or add videos'
                      : 'Everyone in the room can control playback and queue'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={hostControlsOnly}
                aria-label="Toggle host-only playback controls"
                disabled={!isHost}
                data-testid="host-controls-switch"
                onClick={() => onToggleHostControls(!hostControlsOnly)}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition ${
                  hostControlsOnly
                    ? 'border-[#5B3EA8] bg-[#5B3EA8]'
                    : 'border-[#C9AEFF] bg-[#E6D9FF]'
                } disabled:opacity-50`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${
                    hostControlsOnly ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </div>

          {participants.length === 0 ? (
            <p className="text-center text-sm text-[#463370] py-8">
              Waiting for viewers to connect.
            </p>
          ) : (
            <ul className="space-y-2" data-testid="participants-list">
              {participants.map((person) => {
                const isSelf = self?.socketId === person.socketId;
                return (
                  <li
                    key={person.socketId}
                    className="rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-3 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E6D9FF] font-semibold text-xs text-[#1A1033]">
                          {person.username.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-[#1A1033]">
                              {person.username}
                            </span>
                            {isSelf && (
                              <span className="text-[11px] font-mono text-[#463370]">(you)</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            {person.role === 'Host' && (
                              <span className="inline-flex items-center gap-1 rounded bg-[#5B3EA8] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-white">
                                <Crown className="h-2.5 w-2.5" aria-hidden="true" />
                                Host
                              </span>
                            )}
                            {person.role === 'Mod' && (
                              <span className="inline-flex items-center gap-1 rounded bg-[#B79AFF] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#1A1033]">
                                <Shield className="h-2.5 w-2.5" aria-hidden="true" />
                                Mod
                              </span>
                            )}
                            {person.role === 'Member' && (
                              <span className="text-[11px] text-[#463370]">Viewer</span>
                            )}
                          </div>
                        </div>
                      </div>

                      {isSelf && !editingName && (
                        <button
                          type="button"
                          onClick={handleStartRename}
                          data-testid="edit-self-name-btn"
                          aria-label="Change your display name"
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#D9C5FF] bg-[#F2ECFF] px-2.5 text-xs font-medium text-[#1A1033] hover:bg-[#E6D9FF]"
                        >
                          <Pencil className="h-3.5 w-3.5 text-[#5B3EA8]" aria-hidden="true" />
                          <span>Rename</span>
                        </button>
                      )}

                      {isHost && !isSelf && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onSetRole(
                                person.socketId,
                                person.role === 'Mod' ? 'Member' : 'Mod'
                              )
                            }
                            className="min-h-[36px] rounded border border-[#D9C5FF] bg-[#F2ECFF] px-2 text-xs text-[#1A1033] hover:bg-[#E6D9FF]"
                          >
                            {person.role === 'Mod' ? 'Demote' : 'Make Mod'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onSetRole(person.socketId, 'Host')}
                            className="min-h-[36px] rounded border border-[#C9AEFF] bg-[#E6D9FF] px-2 text-xs font-medium text-[#1A1033] hover:bg-[#D9C5FF]"
                          >
                            Make Host
                          </button>
                        </div>
                      )}
                    </div>

                    {isSelf && editingName && (
                      <form onSubmit={handleRenameSubmit} className="mt-2.5 border-t border-[#D9C5FF] pt-2.5 space-y-2">
                        <label htmlFor="self-rename-input" className="block text-xs font-medium text-[#463370]">
                          New Display Name
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            id="self-rename-input"
                            type="text"
                            maxLength={28}
                            value={nameDraft}
                            onChange={(e) => setNameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') setEditingName(false);
                            }}
                            placeholder="Your name"
                            data-testid="self-rename-input"
                            className="min-h-[44px] flex-1 rounded-lg border border-[#D9C5FF] bg-[#F2ECFF] px-2.5 text-sm text-[#1A1033]"
                            autoFocus
                          />
                          <button
                            type="submit"
                            aria-label="Save new display name"
                            data-testid="self-rename-save-btn"
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg bg-[#B79AFF] text-[#1A1033] font-semibold hover:bg-[#C9AEFF]"
                          >
                            <Check className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingName(false)}
                            aria-label="Cancel renaming"
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#D9C5FF] bg-[#F2ECFF] text-[#1A1033] hover:bg-[#E6D9FF]"
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                        {renameError && (
                          <p role="alert" className="text-xs text-rose-800">
                            {renameError}
                          </p>
                        )}
                      </form>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside
        aria-label="Room chat and participants"
        className="hidden lg:block lg:h-[calc(100vh-5.5rem)] lg:sticky lg:top-20"
      >
        {panelContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Chat and participants drawer">
          <div
            className="fixed inset-0 bg-[#1A1033]/50"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="fixed inset-y-2 right-2 w-[calc(100vw-1rem)] max-w-sm z-10">
            {panelContent}
          </div>
        </div>
      )}
    </>
  );
}
