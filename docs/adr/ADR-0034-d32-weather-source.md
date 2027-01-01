# ADR-0034. Open-Meteo as the weather source

- **Decision register:** D-32
- **Status:** approved — owner, 2026-12-30 (said in the working session: "approve open-meteo", and on 2027-01-01: "turn on weather, making sure seniors approve it"; both quoted on pull request #283)
- **Date:** 2026-12-28
- **Deciders:** owner
- **Phase gate:** 09/10
- **Reversal cost:** low; the source sits behind an adapter and the pages read the API, not the provider
- **Related:** [decision register, D-32](../../planning/decisions.md); [D-08 free-tier budget](../../planning/decisions.md#d-08--ci-and-build-budget); [provider worksheet update](../spikes/08-upstream-providers.md#update-2026-12-28-open-meteo); [weather spec](../features/weather/spec.md); [approval list](../security/APPROVAL-LIST.md)

## Context

Cotijuba has no weather source. The design in #228 asks for a temperature pill on the home page and a weather page showing the current conditions, next hours, next days, source, licence and forecast time. The guide has no ads and no subscriptions (D-30), runs on free tiers (D-08), and sends no visitor data upstream (D-13a/D-13b). Calls must stay server-side and cheap enough for the Workers free plan.

Open-Meteo's free API is for non-commercial use and the guide's terms (non-commercial means no ads and no subscriptions) allow that use while the guide stays as it is. Its data are CC BY 4.0, with per-model source licences that can differ. The probe at -1.26, -48.56 on 2026-12-28 found the default model mix uses ECMWF for every hour and variable except UV, which uses NOAA's GFS; UK Met Office is not selected at that point today. The request in [the weather spec](../features/weather/spec.md) asks for 10 variables and at most 7 days, which Open-Meteo counts as one call.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Open-Meteo free API | US$0; global coverage; CC BY 4.0; one counted call for the weather request | Non-commercial only; limits by IP and application, so shared 429s; model mix can change and bring another licence | [Pricing][omPrice], [terms][omTerms], [licence][omLicence] read 2026-12-28; point probe on 2026-12-28 |
| Open-Meteo paid plan | Commercial licence and dedicated endpoint | Paid plan needs the owner and a move off free tiers (D-08); price was not on the pricing page read | [Pricing][omPrice]; owner approval |
| MET Norway | Listed open source under CC BY; usable as the fallback if the guide adds ads or subscriptions | Terms and attribution not checked for this use yet | Checked before switching |
| Keep weather unavailable | No provider risk | The design (#228) and the pages stay without weather | None |

## Decision

(a) Open-Meteo is the weather source for Cotijuba while the guide has no ads and no subscriptions. If the guide adds ads or subscriptions, the free Open-Meteo API becomes commercial use, and MET Norway is the fallback. MET Norway's terms and attribution must be checked before it is used.

(b) Licence: Open-Meteo API data are CC BY 4.0. The guide credits Open-Meteo with a link next to the weather data, links the licence and says what it changed (the numbers are rounded). Today's default model mix is ECMWF (CC BY) for every variable except UV and NOAA (GFS) for UV; it differs from UK Met Office, which is CC BY-SA if it ever enters the mix. Open-Meteo may change the mix, so the probe is repeated and the credits are rechecked when it changes.

(c) Cost and limits: US$0 on the free tier, for non-commercial use only. Limits are 600 calls/minute, 5,000/hour, 10,000/day and 300,000/month, applied by IP address and application. Other Cloudflare customers may share the IP, so 429 answers are normal: the run ends, the last good forecast stays, and the next hourly run asks again. Only a timeout, a network error or a server error is retried in the same run, within the same small bound as tides. More than 10 variables or more than 2 weeks counts as more than one call (15 variables over 2 weeks = 1.5 calls). Asking for at most 10 variables and at most 7 days at one fixed point is one counted call; hourly refresh is 24 calls/day, or 96/day with every retry. Paid plans exist, but their price was not shown on the pricing page read on 2026-12-28 and any paid plan needs the owner (D-08).

(d) The owner approved Open-Meteo on 2026-12-30.

## Evidence

- [Open-Meteo pricing][omPrice] and [terms][omTerms] read on 2026-12-28: non-commercial definition, free limits, IP/application rate limiting, multi-call formula (15 variables over 2 weeks = 1.5 calls).
- [Open-Meteo licence][omLicence] read on 2026-12-28: CC BY 4.0, link beside the data, indicate changes, UK Met Office is CC BY-SA.
- Point probe at -1.26, -48.56 on 2026-12-28: the default model choice equals `ecmwf_ifs` in all 168 hours for everything except UV, and `gfs_seamless` for UV; it differs from `ukmo_seamless`. `ecmwf_ifs` alone has no UV, so the default stays. The answering grid point is -1.3005, -48.4834, about 9.6 km from the requested point; the pages must not call it an on-island measurement.
- [Weather spec](../features/weather/spec.md) and [provider worksheet](../spikes/08-upstream-providers.md#update-2026-12-28-open-meteo) hold the request shape, budget and model-check instructions.

## Consequences

The server adapter fetches one forecast at one fixed point for Cotijuba, validates and stores the last good answer in D1, and the pages read only our API. A 3-hour limit, server-clock Belem time, no saved weather copy offline, all six locales and the attribution link are part of the feature. If the guide adds ads or subscriptions, weather moves to MET Norway under a new check of its terms before the change. If Open-Meteo changes its model mix to include UK Met Office, the CC BY-SA share-alike obligations must be reviewed before continuing to use that answer.

[omPrice]: https://open-meteo.com/en/pricing
[omTerms]: https://open-meteo.com/en/terms
[omLicence]: https://open-meteo.com/en/licence
