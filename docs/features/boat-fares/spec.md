# Boat details

Each schedule can carry kind, minutes, payment methods and one independently sourced fare set. Each named day category can have a different integer amount in centavos. A holiday overrides the ordinary day, with no fallback. The destination calendar governs both the fare table's lifetime and each departure's eligibility. A missing calendar permits table display alone. See SPEC.md §9 and docs/runbooks/launch.md.

Use the existing tabs for a third, conditional panel. Show all four categories there and identify missing prices. Retain operator, departure times, source, check date and expiry. Show only confirmed departure prices in the day, week and Home.
