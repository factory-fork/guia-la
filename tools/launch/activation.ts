// What the owner has approved for the sites, in one place. The launch reads
// it for two things that must agree: the settings it sends for the Worker
// (worker-config.ts) and what it tells the owner before asking to go on
// (cloudflare.ts). Nothing else decides whether a site asks a provider for
// anything.
import { JOBS_OFF, WEATHER_JOB } from "../../apps/api/src/ingest/cron.ts";

/** A weather provider the test site and the live site may ask, or no job. */
export type WeatherActivation = typeof JOBS_OFF | typeof WEATHER_JOB;

/**
 * Whether the test site and the live site ask a provider for a forecast. The
 * local site never does (worker-config.ts).
 *
 * `off` until the owner approves D-32 (planning/decisions.md), which stays
 * `proposed` for now: no provider is activated before that. With it off a
 * launch sends no cron and names no job, so nothing asks Open-Meteo, and the
 * API refuses the weather cron should one arrive.
 *
 * To turn the weather on, record the approval in the register first, then
 * name the provider here. The value is the API's own permission for the
 * weather job (WEATHER_JOB), so this one line moves all three at once: the
 * cron a launch sends, the setting the Worker entry checks, and the line the
 * launch shows the owner.
 */
export const weatherActivation: WeatherActivation = JOBS_OFF;
