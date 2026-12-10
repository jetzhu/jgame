// Who is signed in (parent, learner or nobody), and whether this computer is trusted for kids' sign-in.
// API URLs are relative ("api/..."), so the app works under /jcode/ in production and at / locally.
import { useEffect, useState } from 'preact/hooks';
import { setLocale, getLocale } from './i18n.js';

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || `HTTP ${status}`);
    this.status = status;
    this.code = body?.error || 'network';
    this.body = body || {};
  }
}

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`api/${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, { error: 'network' });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

let state = { loaded: false, user: null, device: null, offline: false };
const subs = new Set();
const set = (next) => {
  state = { ...state, ...next };
  subs.forEach((f) => f(state));
};

export const getSession = () => state;

/** Call fn(state) on every change (outside components). */
export function onSessionChange(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

export async function refreshSession() {
  try {
    const me = await api('GET', 'me');
    set({ loaded: true, user: me.user, device: me.device, offline: false });
  } catch (e) {
    // no server (static preview) or offline: guest mode
    set({ loaded: true, user: null, device: null, offline: e.status === 0 || e.status === 503 || e.status === 404 });
  }
  return state;
}

function signedIn(user) {
  set({ user });
  if (user?.role === 'learner' && user.locale && user.locale !== getLocale()) setLocale(user.locale);
  return refreshSession();
}

export const login = (username, password) => api('POST', 'login', { username, password }).then((r) => signedIn(r.user));
export const pinLogin = (learnerId, pin) => api('POST', 'login/pin', { learner_id: learnerId, pin }).then((r) => signedIn(r.user));
export const acceptInvite = (token, body) => api('POST', `invite/${token}`, body).then((r) => signedIn(r.user));

export async function logout() {
  await api('POST', 'logout').catch(() => {});
  set({ user: null });
  return refreshSession();
}

export async function setDeviceTrust(on) {
  await api(on ? 'POST' : 'DELETE', 'device');
  return refreshSession();
}

export function useSession() {
  const [s, setS] = useState(state);
  useEffect(() => {
    subs.add(setS);
    setS(state);
    return () => subs.delete(setS);
  }, []);
  return s;
}

export const isLearner = (s = state) => s.user?.role === 'learner';
export const isParent = (s = state) => s.user && s.user.role !== 'learner';
