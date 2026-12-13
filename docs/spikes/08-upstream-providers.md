# Phase 08-1e — Upstream provider comparison

**Disposition.** Cotijuba tides and weather stay unavailable until a source is cleared.
Serra has no tides or weather widget in this phase. No provider was activated.
Primary sources below were accessed on **2026-12-13**. Prices are public reference prices
in the listed currencies. No accounts, credentials, API probes or paid calls were used.

## Scope and call budget

- [Phase 07 ingestion contract](../features/phase-07-api/spec.md#requirements)
  defines the fixture-only tide provider, the local-day window and bounded retries.
  The [as-built cron evidence](../features/phase-07-api/plan.md#L918) records
  midnight America/Belem (`0 3 * * *` UTC) and four total attempts per target.
- [Phase 08 profiles and reads](../features/phase-08-verticals/spec.md#design)
  put tides and a display-only unavailable weather card in Cotijuba. Serra Vidraça
  is a [synthetic fixture](../../packages/fixtures/serra/destination.json); a real
  Serra pilot needs an owner-confirmed location, elevation and time zone.
- For comparison, assume one weather refresh daily at the same UTC cadence,
  with the same retry ceiling. Weather has no approved schedule or public contract.
  This prices a daily forecast card. Hourly refresh would need a new budget.
- Each target uses one fixed coordinate or station and one request per attempt.
  Tide uses a sampled series for one local day. Weather uses one model selection,
  at most ten variables and at most seven days of forecast per request.
  Discovery, backfills, extra endpoints and concurrent providers are outside this budget.

| Workload, 31-day month | Scheduled calls | Ceiling with retries | Daily ceiling |
| --- | ---: | ---: | ---: |
| Cotijuba tide, one station and one sampled-series endpoint | 31 | 124 | 4 |
| Cotijuba weather, one fixed forecast location | 31 | 124 | 4 |
| Future weather, Cotijuba plus one real Serra destination | 62 | 248 | 8 |
| Shared service, Cotijuba tide plus two weather locations | 93 | 372 | 12 |
| Current unavailable disposition or one manual annual upload | 0 cron calls | 0 cron calls | 0 |

Each additional weather location adds up to 124 calls/month. A separate tide
extremes request would double the tide budget to 248/month and 8/day.
These ceilings assume a future adapter meters **outbound attempts** across cron
redelivery and overlapping jobs, with limits per provider and account. Stop at
the cap or on quota rejection. Widget loads and offline reads add zero calls.
Only fixed destination coordinates go upstream. The approved ceiling is free-tier
only. Keys, spend, and cloud activation need separate owner approval.
[D-08](../../planning/decisions.md#d-08--ci-and-build-budget) · [Approval list](../security/APPROVAL-LIST.md#always-ask-first)

## Tide candidates — Cotijuba

| Source and coverage | Rights, attribution and storage | Quota, rate and modeled cost |
| --- | --- | --- |
| **OCA Prevê / UFPA.** Exact island station PP000010, 2026 annual predictions. The site flags lack of a local hydrographic zero tie and limits predictions to informational use. 2027 island coverage unknown. [Station index][oca] · [2026 table][oca26] | Copyright notice and source credit are visible. License, required credit wording, digitization, API redistribution, and shared/offline caching rights are unknown. Keep the legacy 2025 JSON out of the pilot. [2025 table][oca25] · [Legacy rights matrix](../legacy/rights-matrix.md#L25) | Public PDF with no listed download charge. Feed, scheduled-use terms, quotas, burst limit and any publication fee unknown. Manual path has zero cron calls and US$0 API spend. |
| **Marinha / CHM.** Official annual high/low predictions list Ilha do Mosqueiro and Porto de Belém in 2026 and 2027. Suitability for Cotijuba and availability of a sampled island series are unknown. [2026 index][chm26] · [2027 index][chm27] | BNDO provides public downloads and may attach restrictions to requested data. Required credit and permission to transcribe, serve through the API and cache these specific outputs remain unknown. Use CHM/DHN plus the actual station and edition in provenance. [BNDO access][chm] | Public download is free. Automated endpoint quota and burst limit unknown. Manual path has zero cron calls and US$0 API spend. |
| **WorldTides.** Worldwide coordinate predictions with sampled heights and datum metadata. Cotijuba source/station, datum and local accuracy unknown. [Coverage][wtCoverage] · [API][wtApi] | Display the returned copyright or a terms-approved alternative. Website subscriptions allow shared caching and display on one public website. Mobile plans allow reuse for the requesting user. Shared native snapshots and public API redistribution require explicit permission. [Terms][wtTerms] | One credit for up to seven days of heights at 30-minute intervals. Budget up to 124 credits/month assuming every attempt is charged. 100 one-time trial credits cover 25 worst-case days. Generic monthly pricing starts at US$4.99 for 20,000 credits. Website-tier price applicability, burst limit and a quote for our full distribution model are unknown. [Pricing][wtPrice] |
| **Stormglass.** Global sampled sea level and separate extremes endpoint. Station metadata includes distance and operator. Cotijuba station, estuary performance and local datum alignment unknown. [Tide docs][sgTide] | Terms grant limited service access. Required attribution, upstream-source obligations, shared cache, public API redistribution and offline retention rights are unknown. [Terms][sgTerms] | Free €0 at 10 requests/day for non-commercial use. Four/day (or eight with extremes) fits for tides alone. Small is €19/month at 500/day; product page lists commercial use while the main pricing page explicitly advertises it from Medium (€49/month at 5,000/day). Confirm plan rights. Burst limit and a quote with cache/distribution rights unknown. [Pricing][sgPrice] · [Product plans][sgMarine] · [Quota FAQ][sgFaq] |

## Weather candidates — Cotijuba and future Serra sites

| Source and coverage | Rights, attribution and storage | Quota, rate and modeled cost |
| --- | --- | --- |
| **Open-Meteo Forecast.** Global model coverage by coordinate, including Brazil. Grid/elevation representativeness for the island and a real Serra trail site remains unverified. [Forecast docs][omDocs] | CC BY 4.0 forecast data permits shared/offline storage and redistribution, including commercial reuse of the data. Credit Open-Meteo and applicable source data, link the license and indicate transformations. Hosted free API access is limited to non-commercial use. [Terms][omTerms] · [License][omLicense] | US$0 if eligible. Listed free limits 600/min, 5,000/hour, 10,000/day and 300,000/month. Eight/day and 248/month fit. Request weighting increases for larger requests. Standard paid budget 1M/month with no daily limit and fixed pricing without per-call overage. Current paid amount unknown from accessible pricing. [Pricing][omPrice] |
| **HG Brasil Weather.** Forecast by Brazilian city or coordinates, resolved to a city. Check which city Cotijuba resolves to and whether the returned forecast represents the chosen Serra terrain. [Weather docs][hgDocs] · [Location lookup][hgLoc] | Public and commercial access tiers. Terms describe third-party sources. A public data license, exact attribution and permission for shared/public/offline copies are unknown. [Terms][hgTerms] | R$0 at 30 requests/day and one city/day. Cotijuba-only fits at four/day if eligible. Two distinct cities exceed the free city cap even at two calls/day. Member lists R$39.90/month equivalent at R$479 billed annually, with 1,000 requests and ten cities/day. Burst and overage terms unknown. [Pricing][hgPrice] |
| **Stormglass Weather.** Global coordinate forecast also covers land. Validate model and representativeness at Cotijuba and a selected Serra site. [Weather docs][sgWeather] | Same unresolved attribution, redistribution and cache terms as tides. [Terms][sgTerms] | €0 at up to eight/day for two weather sites if eligible. Cotijuba tide plus two weather locations can reach 12/day on the same account and exceeds 10/day. The proposed combined pilot would need a lower shared cap or an owner-approved paid plan with confirmed rights. [Pricing][sgPrice] |

## Follow-up and manual path

- **Owner and data editor:** Ask OCA/LAPMAR first for dated permission for the
  Cotijuba edition, a sampled series if available, datum, local time convention,
  required credit, and permission to transform, serve and retain offline.
  Ask CHM/BNDO for the same rights and station suitability if pursuing its tables.
- **API maintainer:** For a future WorldTides or Stormglass evaluation, verify
  station and datum, subdaily samples spanning the local day, per-attempt units,
  burst limits and any quote for public API plus offline/native distribution.
- **Owner and weather maintainer:** Determine hosted free-use eligibility for
  Open-Meteo, or obtain a fixed commercial quote. Confirm HG Brasil city resolution,
  tier eligibility, source terms, attribution, caching and quotas before revisiting.
  Compare forecast resolution and elevation at each actual pilot location.
- **Manual fallback:** An editor may prepare a rights-cleared, provenance-stamped
  upload for an approved station and edition. Record issuer, source URL and edition,
  permission evidence, station and coordinates, datum, units, time zone, validity,
  checked-at and reviewer. Verify against the source and expire at the validity
  boundary. An extrema-only table can support a separately approved table display.
  The daily curve requires actual sampled predictions. Until the evidence exists,
  keep explicit unavailability and preserve previous valid-source provenance.

## Worksheet audit and handoff

- [08-1e audit](../features/phase-08-verticals/plan.md#L391) reviewed against
  the two matrices, the 31-day budget, the unknowns with follow-up owners and
  the OCA/manual dispositions above. Coverage evidence is documentary.
- [08-11 handoff](../features/phase-08-verticals/plan.md#L407) can attach this
  worksheet with unavailable dispositions. Weather acceptance still requires
  the owner's explicit unavailable-only acceptance per the plan.

[oca]: https://oca.eco.br/pt_br/banco-de-dados/tabua-de-mares/
[oca26]: https://oca.eco.br/wp-content/uploads/2026/03/PP000010_previsao.pdf
[oca25]: https://oca.eco.br/wp-content/uploads/2025/01/PP_000010.pdf
[chm]: https://www.marinha.mil.br/chm/bndo/acesso
[chm26]: https://www.marinha.mil.br/chm/tabuas-de-mare-6
[chm27]: https://www.marinha.mil.br/chm/tabuas-de-mare-2027
[wtCoverage]: https://www.worldtides.info/about
[wtApi]: https://www.worldtides.info/apidocs
[wtTerms]: https://www.worldtides.info/terms
[wtPrice]: https://www.worldtides.info/developer
[sgTide]: https://stormglass.io/our-tide-api-better-than-ever/
[sgTerms]: https://stormglass.io/terms-and-conditions/
[sgPrice]: https://stormglass.io/pricing/
[sgMarine]: https://stormglass.io/marine-weather/
[sgFaq]: https://stormglass.io/faq/
[sgWeather]: https://stormglass.io/global-weather/
[omDocs]: https://open-meteo.com/en/docs
[omTerms]: https://open-meteo.com/en/terms
[omLicense]: https://open-meteo.com/en/licence
[omPrice]: https://open-meteo.com/en/pricing
[hgDocs]: https://hgbrasil.com/docs/weather/
[hgLoc]: https://hgbrasil.com/docs/weather/finding
[hgTerms]: https://console.hgbrasil.com/terms
[hgPrice]: https://hgbrasil.com/pricing/
