import { authStorage } from '../features/auth/auth.storage';

export const getApiBase = (): string => {
  const envUrl = import.meta.env.VITE_API_URL;

  // Local development fallback
  if (import.meta.env.DEV) {
    const baseUrl = envUrl || 'http://localhost:5000';
    return baseUrl.replace(/\/+$/, '');
  }

  // When loaded in a browser over HTTPS, auto-upgrade any http:// url to https:// to prevent mixed-content blocking
  if (typeof window !== 'undefined' && window.location.protocol === 'https:') {
    if (envUrl && envUrl.startsWith('http://')) {
      return envUrl.replace(/^http:\/\//, 'https://').replace(/\/+$/, '');
    }
    if (window.location.origin) {
      return window.location.origin;
    }
  }

  // Production mode: if VITE_API_URL is provided, use it
  if (envUrl && envUrl.trim()) {
    return envUrl.trim().replace(/\/+$/, '');
  }

  // In browser, use same-origin (safe for both HTTP and HTTPS)
  if (typeof window !== 'undefined' && window.location.origin) {
    return window.location.origin;
  }

  return 'https://storedge.goodenough.energy';
};

export const API_BASE = getApiBase();

export async function authenticatedFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const token = authStorage.getToken();
  const headers = new Headers(init?.headers);

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(input, {
    ...init,
    headers,
    credentials: 'include',
  });
  if (response.status === 401) {
    window.dispatchEvent(new Event('auth:expired'));
  }
  return response;
}
