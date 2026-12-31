# Boat details

Each schedule can carry kind, minutes, payment methods and one independently sourced fare set. Each named day category can have a different integer amount in centavos. A holiday overrides the ordinary day, with no fallback. The destination calendar governs both the fare table's lifetime and each departure's eligibility. A missing calendar permits table display alone. See SPEC.md §9 and docs/runbooks/launch.md.

Use the existing tabs for a third, conditional panel. Show all four categories there and identify missing prices. Retain operator, departure times, source, check date and expiry. Show only confirmed departure prices in the day, week and Home.

A listed holiday needs a holiday rate. An unlisted date needs explicit inclusive holiday coverage and at least one listed holiday inside that range before the API can select an ordinary rate. A missing, empty or unrelated calendar cannot establish an ordinary fare. The check and expiry dates still bound publication. A malformed stored fare set is dropped as a unit and logged by field name only. Other valid crossing facts remain available.

The payment sentence belongs to the locale and is absent when there are no methods. Home joins only nonempty time and price labels. Both surfaces format integer centavos through the same BRL helper.

Existing v1 clients receive the original timetable fields. The next and route endpoints accept `details=1` for crossing details and checked prices. The schedule list remains unpriced. Each quote includes its fare source, check date and final valid date separately from the timetable source. Saved schedule lists and routes lose all pricing before offline display.

A live file rejects synthetic fare sources independently of the timetable source. Home and Transport recheck priced responses at the server's freshness deadline, even if clock synchronization fails. Keep timetable facts when a refresh fails. A saved route cannot establish current prices offline, so omit both fare tables and individual quotes from the fallback.

A sanitized saved route response carries `X-Guia-Saved-Route: 1` only when replayed by the worker. Cache entries and live responses are not marked. The client exposes the marker only on a validated successful route result, without changing the wire schema or ordinary result shape. The route reader sets `fareDeadline: 0` for that result, including the legacy-key fallback, before checking whether fares exist. The existing status-zero fallback remains due immediately. Schedules, weather and other reads do not acquire this marker. `usePriceRecovery` handles open-route reads: a priced answer reads again immediately at its deadline, while a saved or still-stale answer retries after successive waits of 15, 30, 60 and 120 seconds and then stops automatic retries. Every automatic read requires focus, visibility and a connection; pauses preserve the retry budget, and reconnects coalesce into one read under the same delays.
