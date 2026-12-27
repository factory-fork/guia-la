import { useEffect } from "react";

/** Long enough that a phone whose clock is wrong doesn't ask all the time. */
const ASK_AGAIN_MS = 120_000;

/** Ask for boats again once a page has run out of the ones it was given. */
export function useMoreBoats(ranOut: boolean, retry: () => void): void {
  useEffect(() => {
    if (!ranOut) return;
    const timer = setTimeout(retry, ASK_AGAIN_MS);
    return () => clearTimeout(timer);
  }, [ranOut, retry]);
}
