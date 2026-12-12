// Thin fetch wrapper for the SMMCaptain API. Errors carry the server's message.
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const UNREACHABLE_MESSAGE = 'সার্ভারের সঙ্গে সংযোগ করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।';

/** The API could not be reached at all; `unreachable` lets the admin app show its own English text. */
function unreachable(status) {
  const error = new ApiError(UNREACHABLE_MESSAGE, status);
  error.unreachable = true;
  return error;
}

export async function apiRequest(path, { method = 'GET', body, token, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      cache: 'no-store'
    });
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw unreachable(0);
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    // A 5xx without our JSON error body comes from a proxy (or the dev server) that could not reach the API.
    if (!data?.error && response.status >= 500) throw unreachable(response.status);
    throw new ApiError(data?.error || `Request failed (HTTP ${response.status}).`, response.status);
  }
  return data ?? {};
}
