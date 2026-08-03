import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { createAuthObjectUrl } from "../utils/authFile";

interface UseAuthObjectUrlOptions {
  onError?: (error: unknown) => void;
  logErrors?: boolean;
  retryKey?: unknown;
}

/**
 * Declaratively fetches an authenticated file and returns an Object URL.
 *
 * Pass a `filePath` (or `null`/`undefined` to skip). The hook:
 * - Fetches the file with auth headers and creates an Object URL.
 * - Revokes stale URLs when the path changes or on unmount.
 * - Handles race conditions when the path changes mid-fetch.
 *
 * For imperative usage (e.g. export callbacks) use `useObjectUrl` instead.
 */
export function useAuthObjectUrl(
  filePath: string | null | undefined,
  options: UseAuthObjectUrlOptions = {},
): string | null {
  const { onError, logErrors = true, retryKey } = options;
  const [url, setUrl] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);
  const requestIdRef = useRef(0);
  const revokeOwnedUrl = useCallback(() => {
    const ownedUrl = urlRef.current;
    if (!ownedUrl) return;

    // Clear ownership before invoking the browser API so StrictMode replays or
    // nested cleanup cannot revoke the same URL twice.
    urlRef.current = null;
    URL.revokeObjectURL(ownedUrl);
  }, []);

  useLayoutEffect(() => {
    const requestId = ++requestIdRef.current;

    // A URL belongs to the exact file/retry dependency set that produced it.
    // Clear it before starting the replacement request so consumers never pair
    // a newly-rendered report state with the previous report's PDF.
    revokeOwnedUrl();
    setUrl(null);

    if (!filePath) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    createAuthObjectUrl(filePath, controller.signal)
      .then((objectUrl) => {
        if (cancelled || requestId !== requestIdRef.current) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        revokeOwnedUrl();
        urlRef.current = objectUrl;
        setUrl(objectUrl);
      })
      .catch((err) => {
        if (cancelled || requestId !== requestIdRef.current) return;
        if (logErrors) {
          console.error("Failed to load authenticated file:", err);
        }
        onError?.(err);
        revokeOwnedUrl();
        setUrl(null);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [filePath, logErrors, onError, retryKey, revokeOwnedUrl]);

  useEffect(() => {
    return revokeOwnedUrl;
  }, [revokeOwnedUrl]);

  return url;
}
