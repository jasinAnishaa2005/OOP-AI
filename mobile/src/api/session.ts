import { useAuthStore } from '@/store/auth';

import { ApiError, request, type RequestOptions } from './client';

/** A request with the signed-in user's access token, refreshed once and retried if it has expired. */
export async function authed<T>(path: string, options: Omit<RequestOptions, 'token'> = {}): Promise<T> {
  const store = useAuthStore.getState();
  try {
    return await request<T>(path, { ...options, token: store.accessToken });
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error;
    const token = await store.refresh();
    if (!token) throw new ApiError('Your session has ended. Please sign in again.', 401);
    return request<T>(path, { ...options, token });
  }
}
