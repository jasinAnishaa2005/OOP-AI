import { useAuthStore } from '@/store/auth';

import { ApiError, request, type RequestOptions } from './client';

/** A request with the signed-in user's access token, refreshed once and retried if it has expired. */
export async function authed<T>(path: string, options: Omit<RequestOptions, 'token'> = {}): Promise<T> {
  const store = useAuthStore.getState();
  const sent = store.accessToken;
  try {
    return await request<T>(path, { ...options, token: sent });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    // Another request may already have refreshed the token while this one was in flight.
    const current = useAuthStore.getState().accessToken;
    const token = current && current !== sent ? current : await store.refresh();
    if (!token) throw new ApiError('Your session has ended. Please sign in again.', 401);
    return request<T>(path, { ...options, token });
  }
}
