// ============================================================================
// JOBORA Authentication & Session Token Service
// Salted SHA-256 hashing + JWT-style signed local session tokens
// ============================================================================

const SESSION_KEY = 'jobora_session_v1';
const SALT = 'jobora_salt_v1';

function toBase64Url(str) {
  try {
    return btoa(unescape(encodeURIComponent(str)))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  } catch {
    return 'tok';
  }
}

export async function sha256(input) {
  const salted = `${SALT}:${input}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const data = new TextEncoder().encode(salted);
      const buf = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback below for non-HTTPS contexts
  }
  let h = 2166136261;
  for (let i = 0; i < salted.length; i += 1) {
    h ^= salted.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv_${(h >>> 0).toString(16)}`;
}

export async function createSessionToken(user) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = toBase64Url(
    JSON.stringify({
      sub: user.email,
      name: user.name,
      role: user.role || 'candidate',
      verified: Boolean(user.verified),
      iat: nowSec,
      exp: nowSec + 60 * 60 * 24 * 7, // 7-day expiry
    })
  );
  const sig = (await sha256(`${header}.${payload}`)).slice(0, 24);
  const token = `${header}.${payload}.${sig}`;
  try {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ token, email: user.email, role: user.role || 'candidate', expiresAt: (nowSec + 60 * 60 * 24 * 7) * 1000 })
    );
  } catch {
    // Storage unavailable
  }
  return token;
}

export function getActiveSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw);
    if (!session?.token || Date.now() > (session.expiresAt || 0)) {
      clearSession();
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore
  }
}
