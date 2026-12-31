export const API_URL_BASE = process.env.REACT_APP_API_URL_BASE || '';

const TOKEN_KEY = 'habits_token';
export const SESSION_EXPIRED_EVENT = 'habits:session-expired';

export const getToken = () => window.localStorage.getItem(TOKEN_KEY);
export const setToken = (token) => window.localStorage.setItem(TOKEN_KEY, token);
export const clearToken = () => window.localStorage.removeItem(TOKEN_KEY);

export async function apiFetch(path, options = {}) {
  const token = getToken();
  const headers = { ...options.headers };
  if (token)
    headers.Authorization = `Bearer ${token}`;
  const resp = await fetch(`${API_URL_BASE}${path}`, { ...options, headers });
  if (resp.status === 401 && token) {
    clearToken();
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
  return resp;
}
