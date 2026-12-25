import {
  createDefaultState,
  getReservedAmountForDate,
  getTodayKey,
  mergeStates,
  normalizeDeletedDays,
  normalizeQuickTemplates,
  normalizeReservedHistory,
} from './logic.js';

const STATE_KEY = 'fools_calendar_state_v1';
const SYNC_CONFIG_KEY = 'fools_calendar_sync_v1';
const TABLE_NAME = 'fools_calendar_state';

export function loadLocalState(todayKey) {
  try {
    const raw = localStorage.getItem(STATE_KEY);
    if (!raw) return createDefaultState(todayKey);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.days !== 'object') {
      return createDefaultState(todayKey);
    }
    const reservedHistory = normalizeReservedHistory(
      parsed.reservedHistory,
      parsed.reservedAmount,
      todayKey
    );
    return {
      ...createDefaultState(todayKey),
      ...parsed,
      reservedHistory,
      reservedAmount: getReservedAmountForDate(reservedHistory, todayKey),
      quickTemplates: normalizeQuickTemplates(parsed.quickTemplates),
      days: parsed.days || {},
      deletedDays: normalizeDeletedDays(parsed.deletedDays),
    };
  } catch {
    return createDefaultState(todayKey);
  }
}

export function saveLocalState(state) {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('localStorage save failed:', err);
  }
}

export function loadSyncConfig() {
  const fallback = {
    url: '',
    anonKey: '',
    syncKey: '',
    autoSync: false,
    lastSyncAt: null,
  };
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_KEY);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

export function saveSyncConfig(config) {
  try {
    localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(config));
  } catch (err) {
    console.warn('Sync config save failed:', err);
  }
}

export function isSyncConfigured(config) {
  return Boolean(
    config &&
    config.url?.trim() &&
    config.anonKey?.trim() &&
    config.syncKey?.trim()
  );
}

export function exportStateAsJson(state) {
  const payload = JSON.stringify(state, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `fools-calendar-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function importStateFromFile(file) {
  const text = await file.text();
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || typeof parsed.days !== 'object' || Array.isArray(parsed.days)) {
    throw new Error('Invalid state structure');
  }
  const today = getTodayKey();
  const reservedHistory = normalizeReservedHistory(
    parsed.reservedHistory,
    parsed.reservedAmount,
    today
  );
  return {
    ...parsed,
    reservedHistory,
    reservedAmount: getReservedAmountForDate(reservedHistory, today),
    quickTemplates: normalizeQuickTemplates(parsed.quickTemplates),
    deletedDays: normalizeDeletedDays(parsed.deletedDays),
  };
}

function normalizeUrl(url) {
  return url.trim().replace(/\/+$/, '');
}

function buildHeaders(anonKey, extra = {}) {
  return {
    apikey: anonKey.trim(),
    Authorization: `Bearer ${anonKey.trim()}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

const SYNC_TIMEOUT_MS = 12000;

async function fetchWithTimeout(url, options = {}, timeoutMs = SYNC_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Request timed out');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Two-way merge sync against Supabase PostgREST table (no SDK required).
 * 1. Fetch remote payload for sync_key.
 * 2. Merge local and remote by per-day updatedAt + deletedDays tombstones.
 * 3. Upsert merged payload back to Supabase.
 */
export async function syncWithSupabase(localState, config, { keepalive = false } = {}) {
  if (!isSyncConfigured(config)) {
    throw new Error('Missing Supabase config');
  }

  const baseUrl = normalizeUrl(config.url);
  const syncKey = encodeURIComponent(config.syncKey.trim());
  const endpoint = `${baseUrl}/rest/v1/${TABLE_NAME}`;

  const getRes = await fetchWithTimeout(`${endpoint}?sync_key=eq.${syncKey}&select=payload,updated_at`, {
    method: 'GET',
    headers: buildHeaders(config.anonKey),
    keepalive: Boolean(keepalive),
  });

  if (!getRes.ok) {
    const errText = await getRes.text().catch(() => '');
    throw new Error(`HTTP ${getRes.status} ${errText.slice(0, 80)}`.trim());
  }

  const rows = await getRes.json();
  const remoteState = rows?.[0]?.payload || null;
  const merged = remoteState ? mergeStates(localState, remoteState) : { ...localState };
  merged.updatedAt = new Date().toISOString();

  const body = JSON.stringify({
    sync_key: config.syncKey.trim(),
    payload: merged,
    updated_at: merged.updatedAt,
  });
  const canKeepalive = Boolean(keepalive) && body.length < 60000;

  const upsertRes = await fetchWithTimeout(`${endpoint}?on_conflict=sync_key`, {
    method: 'POST',
    headers: buildHeaders(config.anonKey, {
      Prefer: 'resolution=merge-duplicates,return=minimal',
    }),
    body,
    keepalive: canKeepalive,
  });

  if (!upsertRes.ok) {
    const errText = await upsertRes.text().catch(() => '');
    throw new Error(`HTTP ${upsertRes.status} ${errText.slice(0, 80)}`.trim());
  }

  return {
    state: merged,
    syncedAt: new Date().toISOString(),
  };
}
