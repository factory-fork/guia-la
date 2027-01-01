import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useIsFocused } from "expo-router";
import { isOnline, subscribeOnline } from "@/lib/net";

/** The waits between automatic reads; the last one repeats for reconnects. */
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
 * A return of the connection waits for the same delays, whether or not the
 * prices are stale: a page with nothing saved must not read on every flap.
 * Returns during a wait share one read.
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
  // The next delay counts from here: the last read made here, or the start of
  // a stale episode. Before both, the first return may read at once.
  const last = useRef(-Infinity);
  const used = useRef(0);
  useEffect(() => {
    used.current = 0;
    if (stale) last.current = performance.now();
  }, [input, stale]);

  const ask = useCallback(() => {
    owed.current = false;
    last.current = performance.now();
    refresh();
  }, [refresh]);

  // A new input reads by itself, so it owes nothing of the old one.
  useEffect(
    () => () => {
      owed.current = false;
      immediate.current = false;
      last.current = -Infinity;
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
    let timer: ReturnType<typeof setTimeout> | undefined;

    const pause = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    const resume = () => {
      pause();
      if (!online || !foreground || !focused || !isVisible()) return;
      if (immediate.current) {
        immediate.current = false;
        ask();
      }
      // With live prices, or once the budget is spent, only a reconnect can
      // request another read.
      const retries = stale && used.current < RETRY_DELAYS_MS.length;
      if (!retries && !owed.current) return;
      const delay =
        RETRY_DELAYS_MS[Math.min(used.current, RETRY_DELAYS_MS.length - 1)]!;
      const wait = last.current + delay - performance.now();
      timer = setTimeout(
        () => {
          if (last.current + delay <= performance.now()) {
            if (used.current < RETRY_DELAYS_MS.length) used.current += 1;
            ask();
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
