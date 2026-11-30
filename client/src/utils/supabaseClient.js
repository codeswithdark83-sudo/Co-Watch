import { createClient } from '@supabase/supabase-js';

const STORAGE_KEYS = {
  AUTH: 'watchparty_auth_session',
  PROFILE: 'watchparty_profile_prefs',
  SAVED_ROOMS: 'watchparty_saved_rooms',
  USERS: 'watchparty_local_users'
};

function isSupabaseConfigured() {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim();
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
  if (!url || !key) return false;
  if (url.includes('your-project') || key.includes('your-anon-key')) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const supabase = isSupabaseConfigured()
  ? createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY)
  : null;

export const authMode = supabase ? 'supabase' : 'fallback';

function readJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors in restricted browsers.
  }
}

export function getProfilePreferences() {
  const saved = readJson(STORAGE_KEYS.PROFILE, null);
  return (
    saved || {
      nickname: 'GuestViewer',
      theme: 'dark',
      autoSync: true
    }
  );
}

export function saveProfilePreferences(prefs) {
  const next = { ...getProfilePreferences(), ...prefs };
  writeJson(STORAGE_KEYS.PROFILE, next);
  return next;
}

export function getStoredSession() {
  return readJson(STORAGE_KEYS.AUTH, null);
}

export async function signUpAccount({ email, password, username }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(username || cleanEmail.split('@')[0] || 'Viewer').trim();
  if (!cleanEmail || !password || password.length < 6) {
    throw new Error('Provide a valid email and a password of at least 6 characters.');
  }

  if (supabase) {
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
      options: { data: { username: cleanName } }
    });
    if (error) throw new Error(error.message);
    const session = {
      user: {
        id: data.user?.id || `sb_${Date.now()}`,
        email: cleanEmail,
        username: cleanName
      },
      token: data.session?.access_token || '',
      mode: 'supabase'
    };
    writeJson(STORAGE_KEYS.AUTH, session);
    saveProfilePreferences({ nickname: cleanName });
    return session;
  }

  // Try backend fallback API first so sessions persist across server/client,
  // and mirror in localStorage so offline or isolated tab usage also works.
  try {
    const res = await fetch('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, password, username: cleanName })
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || 'Signup failed.');
    const session = { user: payload.user, token: payload.token, mode: 'fallback' };
    writeJson(STORAGE_KEYS.AUTH, session);
    saveProfilePreferences({ nickname: payload.user.username });
    return session;
  } catch (err) {
    if (err.message && !err.message.includes('Failed to fetch')) {
      throw err;
    }
    const users = readJson(STORAGE_KEYS.USERS, {});
    if (users[cleanEmail]) {
      throw new Error('An account with that email already exists locally.');
    }
    const user = { id: `local_${Date.now()}`, email: cleanEmail, username: cleanName };
    users[cleanEmail] = { ...user, password };
    writeJson(STORAGE_KEYS.USERS, users);
    const session = { user, token: `local_${Date.now()}`, mode: 'fallback' };
    writeJson(STORAGE_KEYS.AUTH, session);
    saveProfilePreferences({ nickname: cleanName });
    return session;
  }
}

export async function signInAccount({ email, password }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !password) {
    throw new Error('Email and password are required.');
  }

  if (supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password
    });
    if (error) throw new Error(error.message);
    const username = data.user.user_metadata?.username || cleanEmail.split('@')[0];
    const session = {
      user: { id: data.user.id, email: data.user.email, username },
      token: data.session.access_token,
      mode: 'supabase'
    };
    writeJson(STORAGE_KEYS.AUTH, session);
    saveProfilePreferences({ nickname: username });
    return session;
  }

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, password })
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || 'Login failed.');
    const session = { user: payload.user, token: payload.token, mode: 'fallback' };
    writeJson(STORAGE_KEYS.AUTH, session);
    saveProfilePreferences({ nickname: payload.user.username });
    return session;
  } catch (err) {
    if (err.message && !err.message.includes('Failed to fetch')) {
      throw err;
    }
    const users = readJson(STORAGE_KEYS.USERS, {});
    const found = users[cleanEmail];
    if (!found || found.password !== password) {
      throw new Error('Invalid email or password.');
    }
    const session = {
      user: { id: found.id, email: found.email, username: found.username },
      token: `local_${Date.now()}`,
      mode: 'fallback'
    };
    writeJson(STORAGE_KEYS.AUTH, session);
    saveProfilePreferences({ nickname: found.username });
    return session;
  }
}

export async function signOutAccount() {
  if (supabase) {
    await supabase.auth.signOut().catch(() => {});
  }
  try {
    window.localStorage.removeItem(STORAGE_KEYS.AUTH);
  } catch {
    // Ignore.
  }
}

export async function listSavedRooms(userId) {
  const localRooms = readJson(STORAGE_KEYS.SAVED_ROOMS, []);
  if (!userId) return localRooms;

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('saved_rooms')
        .select('*')
        .eq('user_id', userId)
        .order('saved_at', { ascending: false });
      if (!error && Array.isArray(data)) return data;
    } catch {
      // Fallback below.
    }
  }

  try {
    const res = await fetch(`/api/saved-rooms?userId=${encodeURIComponent(userId)}`);
    if (res.ok) {
      const payload = await res.json();
      if (Array.isArray(payload.rooms) && payload.rooms.length > 0) {
        return payload.rooms;
      }
    }
  } catch {
    // Use localStorage fallback.
  }
  return localRooms;
}

export async function saveRoomBookmark(userId, room) {
  const entry = {
    id: `bm_${room.roomId}`,
    room_id: room.roomId,
    title: room.title || `Room ${room.roomId}`,
    media_url: room.mediaUrl || '',
    saved_at: new Date().toISOString()
  };

  const current = readJson(STORAGE_KEYS.SAVED_ROOMS, []);
  const nextLocal = [entry, ...current.filter((item) => item.room_id !== room.roomId)];
  writeJson(STORAGE_KEYS.SAVED_ROOMS, nextLocal);

  if (userId) {
    try {
      await fetch('/api/saved-rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          roomId: room.roomId,
          title: room.title,
          mediaUrl: room.mediaUrl
        })
      });
    } catch {
      // LocalStorage already saved.
    }
  }

  return nextLocal;
}

export async function removeRoomBookmark(userId, roomId) {
  const current = readJson(STORAGE_KEYS.SAVED_ROOMS, []);
  const nextLocal = current.filter((item) => item.room_id !== roomId);
  writeJson(STORAGE_KEYS.SAVED_ROOMS, nextLocal);

  if (userId) {
    try {
      await fetch(`/api/saved-rooms/${encodeURIComponent(roomId)}?userId=${encodeURIComponent(userId)}`, {
        method: 'DELETE'
      });
    } catch {
      // LocalStorage already updated.
    }
  }

  return nextLocal;
}
