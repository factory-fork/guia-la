import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useIsFocused } from "expo-router";
import { isOnline, subscribeOnline } from "@/lib/net";

/** The waits between reads while prices are missing; after the last, stop. */
const RETRY_DELAYS_MS = [15_000, 30_000, 60_000, 120_000];

/** Native has no document; route focus and app state supply visibility there. */
function isVisible(): boolean {
  return (
    typeof document === "undefined" || document.visibilityState !== "hidden"
  );
}

function subscribeVisible(listener: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  document.addEventListener("visibilitychange", listener);
  return () => document.removeEventListener("visibilitychange", listener);
}

/**
 * Reads boats again behind the screen, and only while the page is visible and
 * online: once for a deadline or a return of the connection, and then, for as
 * long as the prices are `stale`, after each growing delay. A refresh that
 * fails changes nothing on the screen, so the delays never depend on one.
 *
 * A stale episode has one timer and one budget; hiding the page or losing the
 * connection pauses it and never starts it over.
 *
 * `expired` says that the stale answer had prices until its deadline, so a
 * read is due at once. A saved timetable is itself the answer to a read that
 * just failed, and waits for the first delay.
 *
 * Returns a refresh for the host, which the next delay counts from too.
 */
export function usePriceRecovery(
  input: string,
  stale: boolean,
  expired: boolean,
  refresh: () => void,
): () => void {
  const focused = useIsFocused();
  // A read that is due, held here while the page is hidden or offline.
  const owed = useRef(false);
  const immediate = useRef(false);
  // When the last read began: the next delay counts from it.
  const last = useRef(0);

  const ask = useCallback(() => {
    owed.current = false;
    last.current = performance.now();
    refresh();
  }, [refresh]);

  // A new input reads by itself, so it owes nothing of the old one.
  useEffect(
    () => () => {
      owed.current = false;
    },
    [input],
  );

  // Before the effect below, which makes the read when the page may.
  useEffect(() => {
    if (expired) {
      owed.current = true;
      immediate.current = true;
    }
  }, [expired]);

  useEffect(() => {
    let online = isOnline();
    let foreground = AppState.currentState === "active";
    let used = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    last.current = performance.now();

    const pause = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const resume = () => {
      pause();
      if (!online || !foreground || !focused || !isVisible()) return;
      if (owed.current) {
        const minimumWait =
          last.current + RETRY_DELAYS_MS[0]! - performance.now();
        if (
          (immediate.current || minimumWait <= 0) &&
          used < RETRY_DELAYS_MS.length
        ) {
          const nowImmediate = immediate.current;
          immediate.current = false;
          if (!nowImmediate) used += 1;
          ask();
        }
      }
      const delay = RETRY_DELAYS_MS[used];
      if (!stale || delay === undefined || used >= RETRY_DELAYS_MS.length)
        return;
      const wait = last.current + delay - performance.now();
      timer = setTimeout(
        () => {
          // Another read may have begun since: then wait from that one.
          if (last.current + delay <= performance.now()) {
            if (used < RETRY_DELAYS_MS.length) {
              used += 1;
              ask();
            }
          }
          resume();
        },
        Math.max(0, Math.ceil(wait)),
      );
    };

    const stopOnline = subscribeOnline((value) => {
      online = value;
      // The offline worker may have answered with the saved timetable, which
      // has no prices. Read again on the return.
      if (value) {
        owed.current = true;
        immediate.current = true;
      }
      resume();
    });
    const stopVisible = subscribeVisible(resume);
    const appSubscription = AppState.addEventListener("change", (state) => {
      foreground = state === "active";
      resume();
    });
    resume();
    return () => {
      pause();
      stopOnline();
      stopVisible();
      appSubscription.remove();
    };
  }, [input, stale, ask, focused]);

  return ask;
}
