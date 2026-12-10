import { useEffect, useRef, useState } from 'react';
import type { AnalysisRecord } from '../../../shared/types';
import { api, describeError } from '../api/client';

const POLL_INTERVAL_MS = 1200;

interface PollingState {
  analysis: AnalysisRecord | null;
  error: string | null;
}

/**
 * Loads an analysis and keeps polling while it is running. Requests are
 * aborted and timers cleared when the id changes or the component unmounts.
 */
export function useAnalysisPolling(analysisId: string | null, onSettled?: () => void): PollingState {
  const [state, setState] = useState<PollingState>({ analysis: null, error: null });
  // Latest callback without restarting the polling effect when it changes identity.
  const onSettledRef = useRef(onSettled);
  useEffect(() => {
    onSettledRef.current = onSettled;
  }, [onSettled]);

  useEffect(() => {
    if (!analysisId) {
      setState({ analysis: null, error: null });
      return;
    }
    const controller = new AbortController();
    let timer: number | undefined;
    let cancelled = false;
    setState({ analysis: null, error: null });

    const poll = async (): Promise<void> => {
      try {
        const analysis = await api.getAnalysis(analysisId, controller.signal);
        if (cancelled) return;
        setState({ analysis, error: null });
        if (analysis.status === 'running') {
          timer = window.setTimeout(() => void poll(), POLL_INTERVAL_MS);
        } else {
          onSettledRef.current?.();
        }
      } catch (error) {
        if (cancelled || (error instanceof DOMException && error.name === 'AbortError')) return;
        setState((prev) => ({ analysis: prev.analysis, error: describeError(error) }));
      }
    };
    void poll();

    return () => {
      cancelled = true;
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [analysisId]);

  return state;
}
