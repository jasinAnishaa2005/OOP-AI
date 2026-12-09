import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { ApiError } from '@/api/client';

export type ApiState<T> = {
  data: T | undefined;
  error: string | null;
  /** First load, with nothing to show yet. */
  loading: boolean;
  /** A pull-to-refresh reload while the old data stays visible. */
  refreshing: boolean;
  reload: () => Promise<void>;
  setData: (data: T) => void;
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return 'Something went wrong. Please try again.';
}

type Loaded<T> = { key: string; data?: T; error: string | null };

/**
 * Loads `fetcher` on mount and whenever `deps` (plain values, compared by JSON) change;
 * optionally polls every `pollMs` while `poll(data)` holds.
 */
export function useApi<T>(
  fetcher: () => Promise<T>,
  deps: unknown[],
  options: { pollMs?: number; poll?: (data: T) => boolean; enabled?: boolean; keepPrevious?: boolean } = {},
): ApiState<T> {
  const { pollMs, poll, enabled = true, keepPrevious = false } = options;
  const key = JSON.stringify(deps);
  const [loaded, setLoaded] = useState<Loaded<T>>({ key: '', error: null });
  const [refreshing, setRefreshing] = useState(false);
  const fetchRef = useRef(fetcher);
  const generation = useRef(0);

  useEffect(() => {
    fetchRef.current = fetcher;
  });

  const fetchFor = useCallback(async (forKey: string, silent: boolean) => {
    const id = ++generation.current;
    try {
      const value = await fetchRef.current();
      if (id === generation.current) setLoaded({ key: forKey, data: value, error: null });
    } catch (e) {
      if (id !== generation.current) return;
      // A failed reload or background poll keeps showing the last good data.
      setLoaded((s) => {
        const same = s.key === forKey;
        if (silent && same) return s;
        return { key: forKey, data: same ? s.data : undefined, error: errorMessage(e) };
      });
    }
  }, []);

  useEffect(() => {
    if (enabled) void fetchFor(key, false);
  }, [enabled, key, fetchFor]);

  // Screens stay mounted under pushed routes, so refetch silently when one regains focus after a mutation elsewhere.
  const latest = useRef({ key, enabled });
  useEffect(() => {
    latest.current = { key, enabled };
  });
  const focusedOnce = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true;
        return;
      }
      if (latest.current.enabled) void fetchFor(latest.current.key, true);
    }, [fetchFor]),
  );

  const current = loaded.key === key ? loaded : undefined;
  // keepPrevious: show the last data while new arguments load (e.g. Load more), so lists don't blank and lose scroll.
  const stale = keepPrevious && !current && loaded.data !== undefined;
  const data = current?.data ?? (stale ? loaded.data : undefined);
  // Polling waits for the current arguments' data, so it never supersedes their first load.
  const polled = current?.data;
  const shouldPoll = enabled && !!pollMs && polled !== undefined && (poll ? poll(polled) : true);
  useEffect(() => {
    if (!shouldPoll) return;
    const timer = setInterval(() => void fetchFor(key, true), pollMs);
    return () => clearInterval(timer);
  }, [shouldPoll, pollMs, key, fetchFor]);

  const reload = useCallback(async () => {
    setRefreshing(true);
    await fetchFor(key, false);
    setRefreshing(false);
  }, [fetchFor, key]);
  const setData = useCallback((value: T) => setLoaded({ key, data: value, error: null }), [key]);

  return { data, error: current?.error ?? null, loading: enabled && !current && !stale, refreshing, reload, setData };
}
