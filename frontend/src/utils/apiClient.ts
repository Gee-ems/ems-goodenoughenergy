import { authStorage } from '../features/auth/auth.storage';

export const getApiBase = (): string => {
  const envUrl = import.meta.env.VITE_API_URL;

  if (import.meta.env.DEV) {
    const baseUrl = envUrl || 'http://localhost:5000';
    return baseUrl.replace(/\/+$/, '');
  }

  // Production mode: fail closed if VITE_API_URL is missing or empty
  if (!envUrl || !envUrl.trim()) {
    throw new Error('FATAL: VITE_API_URL environment variable is required in production builds.');
  }

  return envUrl.trim().replace(/\/+$/, '');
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
