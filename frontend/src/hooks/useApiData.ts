import { useCallback, useEffect, useState } from 'react';
import { getErrorMessage } from '../lib/api';

interface ApiState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

/**
 * Small data-fetching hook. Keeps previously loaded data visible during
 * reloads, supports retry, and ignores stale responses after unmount.
 */
export function useApiData<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<ApiState<T>>({ data: null, loading: true, error: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    setState((prev) => ({ ...prev, loading: true, error: null }));
    loader()
      .then((data) => {
        if (active) setState({ data, loading: false, error: null });
      })
      .catch((err) => {
        if (active) {
          setState((prev) => ({ data: prev.data, loading: false, error: getErrorMessage(err) }));
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const initialLoading = state.loading && state.data === null;

  return { ...state, initialLoading, reload };
}
