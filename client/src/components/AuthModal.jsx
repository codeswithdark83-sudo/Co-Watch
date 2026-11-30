import React, { useEffect, useState } from 'react';
import { X, LogIn, UserPlus, LogOut, User } from 'lucide-react';
import {
  authMode,
  signInAccount,
  signOutAccount,
  signUpAccount
} from '../utils/supabaseClient';

export default function AuthModal({
  isOpen,
  onClose,
  session,
  profilePrefs,
  onSessionChange,
  onProfileChange
}) {
  const [tab, setTab] = useState('profile');
  const [nickname, setNickname] = useState(profilePrefs?.nickname || 'GuestViewer');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [statusMsg, setStatusMsg] = useState(null);

  useEffect(() => {
    setNickname(profilePrefs?.nickname || 'GuestViewer');
  }, [profilePrefs?.nickname]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSaveNickname = (e) => {
    e.preventDefault();
    const cleaned = nickname.trim().slice(0, 28) || 'GuestViewer';
    onProfileChange({ nickname: cleaned });
    setStatusMsg(`Display nickname updated to "${cleaned}".`);
    setError(null);
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      const nextSession =
        tab === 'signup'
          ? await signUpAccount({ email, password, username })
          : await signInAccount({ email, password });
      onSessionChange(nextSession);
      onProfileChange({ nickname: nextSession.user.username });
      setStatusMsg(`Signed in as ${nextSession.user.username}.`);
      setEmail('');
      setPassword('');
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOutAccount();
    onSessionChange(null);
    setStatusMsg('Signed out.');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="fixed inset-0 bg-[#1A1033]/50 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-md rounded-xl border border-[#D9C5FF] bg-[#FAF7FF] p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#D9C5FF]">
          <div>
            <h2 id="auth-modal-title" className="text-lg font-semibold text-[#1A1033]">
              Viewer Account & Profile
            </h2>
            <p className="text-xs text-[#463370] mt-0.5">
              {authMode === 'supabase'
                ? 'Connected to Supabase Auth'
                : 'Local Fallback Mode (no Supabase env configured)'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#D9C5FF] bg-[#F2ECFF] text-[#1A1033] hover:bg-[#E6D9FF]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 flex gap-2" role="tablist" aria-label="Account options">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'profile'}
            onClick={() => {
              setTab('profile');
              setError(null);
              setStatusMsg(null);
            }}
            className={`min-h-[44px] flex-1 rounded-lg px-3 text-sm font-medium transition ${
              tab === 'profile'
                ? 'bg-[#B79AFF] text-[#1A1033] font-semibold'
                : 'bg-[#F2ECFF] text-[#1A1033] hover:bg-[#E6D9FF]'
            }`}
          >
            Profile
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'login'}
            onClick={() => {
              setTab('login');
              setError(null);
              setStatusMsg(null);
            }}
            className={`min-h-[44px] flex-1 rounded-lg px-3 text-sm font-medium transition ${
              tab === 'login'
                ? 'bg-[#B79AFF] text-[#1A1033] font-semibold'
                : 'bg-[#F2ECFF] text-[#1A1033] hover:bg-[#E6D9FF]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'signup'}
            onClick={() => {
              setTab('signup');
              setError(null);
              setStatusMsg(null);
            }}
            className={`min-h-[44px] flex-1 rounded-lg px-3 text-sm font-medium transition ${
              tab === 'signup'
                ? 'bg-[#B79AFF] text-[#1A1033] font-semibold'
                : 'bg-[#F2ECFF] text-[#1A1033] hover:bg-[#E6D9FF]'
            }`}
          >
            Sign Up
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900">
            {error}
          </p>
        )}

        {statusMsg && (
          <p role="status" className="mt-3 rounded-lg border border-[#C9AEFF] bg-[#E6D9FF] px-3 py-2 text-xs text-[#1A1033]">
            {statusMsg}
          </p>
        )}

        {tab === 'profile' ? (
          <div className="mt-4 space-y-4">
            {session?.user && (
              <div className="flex items-center justify-between rounded-lg border border-[#D9C5FF] bg-[#F2ECFF] p-3">
                <div className="flex items-center gap-2.5">
                  <User className="h-5 w-5 text-[#5B3EA8]" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-medium text-[#1A1033]">{session.user.username}</p>
                    <p className="text-xs text-[#463370]">{session.user.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#D9C5FF] bg-[#FAF7FF] px-3 text-xs font-medium text-[#1A1033] hover:bg-[#E6D9FF]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  Sign Out
                </button>
              </div>
            )}

            <form onSubmit={handleSaveNickname} className="space-y-3">
              <div>
                <label htmlFor="profile-nickname" className="block text-xs font-medium text-[#463370] mb-1">
                  Display Nickname in Rooms
                </label>
                <input
                  id="profile-nickname"
                  type="text"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="Your nickname"
                  className="min-h-[44px] w-full rounded-lg border border-[#D9C5FF] bg-[#F2ECFF] px-3 text-sm text-[#1A1033]"
                />
              </div>
              <button
                type="submit"
                className="min-h-[44px] w-full rounded-lg bg-[#B79AFF] px-4 text-sm font-semibold text-[#1A1033] hover:bg-[#C9AEFF]"
              >
                Save Profile Settings
              </button>
            </form>
          </div>
        ) : (
          <form onSubmit={handleAuthSubmit} className="mt-4 space-y-3">
            {tab === 'signup' && (
              <div>
                <label htmlFor="auth-username" className="block text-xs font-medium text-[#463370] mb-1">
                  Username
                </label>
                <input
                  id="auth-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Display name"
                  required
                  className="min-h-[44px] w-full rounded-lg border border-[#D9C5FF] bg-[#F2ECFF] px-3 text-sm text-[#1A1033]"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-[#463370] mb-1">
                Email Address
              </label>
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@example.com"
                required
                className="min-h-[44px] w-full rounded-lg border border-[#D9C5FF] bg-[#F2ECFF] px-3 text-sm text-[#1A1033]"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-[#463370] mb-1">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                required
                minLength={6}
                className="min-h-[44px] w-full rounded-lg border border-[#D9C5FF] bg-[#F2ECFF] px-3 text-sm text-[#1A1033]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#B79AFF] px-4 text-sm font-semibold text-[#1A1033] hover:bg-[#C9AEFF] disabled:opacity-60"
            >
              {tab === 'signup' ? (
                <UserPlus className="h-4 w-4" aria-hidden="true" />
              ) : (
                <LogIn className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{loading ? 'Please wait...' : tab === 'signup' ? 'Create Account' : 'Sign In'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
