/** Calls to our own API, through this server. */
export async function api<T = Record<string, unknown>>(path: string, body?: unknown, method = 'POST'): Promise<{ status: number; data: T }> {
  try {
    const res = await fetch(`/api${path}`, body === undefined ? undefined : {
      method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as T };
  } catch {
    return { status: 0, data: {} as T };
  }
}

export const problem = (status: number) =>
  status === 0 || status >= 500 ? 'Slate cannot be reached. Check your connection and try again.'
    : status === 429 ? 'Too many tries. Wait a minute, then try again.'
      : null;
