# Intent: weather for Cotijuba

- **Problem:** Visitors see no real weather for Cotijuba. The home design
  (#219) has a temperature in the header and a weather card, and issue #228
  asks for a weather page, but the site has no weather source, ingestion or
  public contract. The tides page still shows a "no source" weather card.
- **Outcome:** The launch site shows a real Open-Meteo forecast for Cotijuba on
  the home page and on `/<locale>/weather`, in the design of the owner's
  drawings (`hoje.png` and `tempo.png`), with source, licence and forecast time.
  When a fresh forecast is not available, the home page leaves the weather out
  and the weather page says why and offers a retry; nothing shows old numbers
  as current. The weather source is Open-Meteo, approved as D-32 (owner,
  2026-12-30); the launch configuration enables it, and a site shows live
  weather only after its next launch and the first successful hourly run.
- **Affected users and systems:** visitors on phones (including 320 px), the
  home page, the new weather page, the tides page's old weather card, the
  offline worker, the launch Worker's scheduled trigger, the API Worker, D1,
  the contract/OpenAPI/client files, and the old app's `/weather` and `/clima`
  addresses.
- **Constraints:** free tiers only (D-08); Open-Meteo free API is for
  non-commercial use, and the guide has no ads and no subscriptions (D-30); D-32
  is approved (owner, 2026-12-30), and MET Norway is the fallback if ads or
  subscriptions are added; no visitor data goes upstream; one fixed point at
  most 10 variables for at most 7 days is one counted call; at most hourly
  refresh, 24 calls/day and 96 with every retry; forecasts older than 3 hours
  are unavailable; all time and freshness come from the server's clock in
  `America/Belem`, not the phone; no saved forecast copy offline; every text is
  in en, pt-BR, es, fr, nl and de (D-14); the weather page is an app page at
  `/<locale>/weather`, not a new widget package, because a new package needs
  `package.json` and lockfile changes; icons are drawn here or licensed for this
  use; the privacy page does not change; no beach advice; UV notes appear from
  3 up and rain is called "likely" from 50%; tests are written red first; no
  deploy, cloud resources, spending or `visual:update` without the owner.
- **Open questions:** if the guide ever adds ads or subscriptions, MET Norway's
  terms and attribution must be checked before using it as the fallback, and
  the Open-Meteo model mix must be checked again when Open-Meteo changes its
  default choice.
- **Sources:** the owner's brief for #228 and the drawings in `.state/drawings/`
  (examples only; the brief wins where they differ); [D-32](../../../planning/decisions.md);
  [Open-Meteo pricing](https://open-meteo.com/en/pricing),
  [terms](https://open-meteo.com/en/terms) and
  [licence](https://open-meteo.com/en/licence), read 2026-12-28;
  [provider worksheet](../../spikes/08-upstream-providers.md#update-2026-12-28-open-meteo).
