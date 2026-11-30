import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

function isValidSupabaseConfig(url, key) {
  if (!url || !key) return false;
  if (url.includes('your-project') || key.includes('your-anon-key')) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function createStorageAdapter() {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabaseKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY)?.trim();
  const useSupabase = isValidSupabaseConfig(supabaseUrl, supabaseKey);

  if (useSupabase) {
    const client = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    return createLiveSupabaseAdapter(client);
  }

  return createMemoryFallbackAdapter();
}

function createLiveSupabaseAdapter(supabase) {
  const memoryFallback = createMemoryFallbackAdapter();

  return {
    mode: 'supabase',
    async signUp({ email, password, username }) {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { username } }
      });
      if (error) throw new Error(error.message);
      return {
        user: {
          id: data.user?.id || crypto.randomUUID(),
          email,
          username: username || email.split('@')[0]
        },
        token: data.session?.access_token || crypto.randomUUID(),
        mode: 'supabase'
      };
    },
    async signIn({ email, password }) {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
      return {
        user: {
          id: data.user.id,
          email: data.user.email,
          username: data.user.user_metadata?.username || email.split('@')[0]
        },
        token: data.session.access_token,
        mode: 'supabase'
      };
    },
    async getUserFromToken(token) {
      if (!token) return null;
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data?.user) return null;
      return {
        id: data.user.id,
        email: data.user.email,
        username: data.user.user_metadata?.username || data.user.email?.split('@')[0] || 'Viewer'
      };
    },
    async listSavedRooms(userId) {
      try {
        const { data, error } = await supabase
          .from('saved_rooms')
          .select('*')
          .eq('user_id', userId)
          .order('saved_at', { ascending: false });
        if (error) return memoryFallback.listSavedRooms(userId);
        return data || [];
      } catch {
        return memoryFallback.listSavedRooms(userId);
      }
    },
    async saveRoom(userId, room) {
      try {
        const payload = {
          user_id: userId,
          room_id: room.roomId,
          title: room.title || `Room ${room.roomId}`,
          media_url: room.mediaUrl || '',
          saved_at: new Date().toISOString()
        };
        const { data, error } = await supabase
          .from('saved_rooms')
          .upsert(payload, { onConflict: 'user_id,room_id' })
          .select()
          .single();
        if (error) return memoryFallback.saveRoom(userId, room);
        return data;
      } catch {
        return memoryFallback.saveRoom(userId, room);
      }
    },
    async deleteSavedRoom(userId, roomId) {
      try {
        const { error } = await supabase
          .from('saved_rooms')
          .delete()
          .eq('user_id', userId)
          .eq('room_id', roomId);
        if (error) return memoryFallback.deleteSavedRoom(userId, roomId);
        return true;
      } catch {
        return memoryFallback.deleteSavedRoom(userId, roomId);
      }
    }
  };
}

function createMemoryFallbackAdapter() {
  const usersByEmail = new Map();
  const sessions = new Map();
  const savedRoomsByUser = new Map();

  function hashPassword(password) {
    return crypto.createHash('sha256').update(String(password)).digest('hex');
  }

  return {
    mode: 'fallback',
    async signUp({ email, password, username }) {
      const normalizedEmail = String(email || '').trim().toLowerCase();
      if (!normalizedEmail || !password) {
        throw new Error('Email and password are required.');
      }
      if (usersByEmail.has(normalizedEmail)) {
        throw new Error('An account with that email already exists.');
      }
      const user = {
        id: `usr_${crypto.randomUUID().slice(0, 12)}`,
        email: normalizedEmail,
        username: (username || normalizedEmail.split('@')[0] || 'Viewer').trim().slice(0, 28),
        passwordHash: hashPassword(password)
      };
      usersByEmail.set(normalizedEmail, user);
      const token = `mock_${crypto.randomBytes(16).toString('hex')}`;
      const publicUser = { id: user.id, email: user.email, username: user.username };
      sessions.set(token, publicUser);
      return { user: publicUser, token, mode: 'fallback' };
    },
    async signIn({ email, password }) {
      const normalizedEmail = String(email || '').trim().toLowerCase();
      if (!normalizedEmail || !password) {
        throw new Error('Email and password are required.');
      }
      let existing = usersByEmail.get(normalizedEmail);
      if (!existing) {
        // Auto-provision in local fallback mode only if user did not register first,
        // or return helpful credentials check if they did register with a different password.
        throw new Error('Account not found. Create an account first or use Guest mode.');
      }
      if (existing.passwordHash !== hashPassword(password)) {
        throw new Error('Incorrect password.');
      }
      const token = `mock_${crypto.randomBytes(16).toString('hex')}`;
      const publicUser = { id: existing.id, email: existing.email, username: existing.username };
      sessions.set(token, publicUser);
      return { user: publicUser, token, mode: 'fallback' };
    },
    async getUserFromToken(token) {
      if (!token) return null;
      return sessions.get(token) || null;
    },
    async listSavedRooms(userId) {
      return savedRoomsByUser.get(userId) || [];
    },
    async saveRoom(userId, room) {
      const current = savedRoomsByUser.get(userId) || [];
      const filtered = current.filter((item) => item.room_id !== room.roomId);
      const record = {
        id: `saved_${crypto.randomUUID().slice(0, 8)}`,
        user_id: userId,
        room_id: room.roomId,
        title: room.title || `Room ${room.roomId}`,
        media_url: room.mediaUrl || '',
        saved_at: new Date().toISOString()
      };
      const updated = [record, ...filtered];
      savedRoomsByUser.set(userId, updated);
      return record;
    },
    async deleteSavedRoom(userId, roomId) {
      const current = savedRoomsByUser.get(userId) || [];
      savedRoomsByUser.set(
        userId,
        current.filter((item) => item.room_id !== roomId)
      );
      return true;
    }
  };
}
