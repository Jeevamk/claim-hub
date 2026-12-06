import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router";

/**
 * List filters, sort and page kept in the URL (?page=2&status=approved), so a
 * filtered view survives a reload, works with Back and can be shared as a link.
 */
export const useListParams = <K extends string>(keys: readonly K[]) => {
  const [params, setParams] = useSearchParams();

  const values = Object.fromEntries(keys.map((key) => [key, params.get(key) ?? ""])) as Record<K, string>;
  const page = Math.max(1, Number(params.get("page")) || 1);

  /** Changing a filter goes back to page 1; empty values are removed from the URL. */
  const set = useCallback(
    (changes: Partial<Record<K | "page", string | number | null>>) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(changes)) {
            if (value === null || value === undefined || value === "") next.delete(key);
            else next.set(key, String(value));
          }
          if (!("page" in changes)) next.delete("page");
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  return { values, page, set };
};

/** The value, but only after it stopped changing for `delay` ms (search boxes). */
export const useDebouncedValue = <T,>(value: T, delay = 300) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
};
