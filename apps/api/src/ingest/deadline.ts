// One provider call against its deadline, shared by the tide and the weather
// job. The timeout is injected, so the rule is testable without waiting.
import type { IngestDeps } from "./job";

/**
 * The call's own result, or `failed(reason)` when it threw or took longer
 * than `timeoutMs`. Never throws for the call, and never passes on what it
 * threw: only a fixed reason code.
 */
export async function raceDeadline<T>(
  call: (signal: AbortSignal) => Promise<T>,
  failed: (reason: "provider_error" | "timeout") => T,
  deps: Pick<IngestDeps, "timeout">,
  timeoutMs: number,
): Promise<T> {
  const request = new AbortController();
  const deadline = new AbortController();
  // The call sits inside the chain: a non-async adapter that throws before
  // returning a promise is a provider_error like a rejected one.
  const answered = Promise.resolve()
    .then(() => call(request.signal))
    .catch(() => failed("provider_error"));
  const timedOut = deps.timeout(timeoutMs, deadline.signal).then(() => {
    request.abort();
    return failed("timeout");
  });
  try {
    return await Promise.race([answered, timedOut]);
  } finally {
    // Settled either way: clear the deadline's timer. The request itself is
    // aborted only by the timeout branch above.
    deadline.abort();
  }
}
