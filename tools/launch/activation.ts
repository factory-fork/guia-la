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
 * D-32 approves Open-Meteo. WEATHER_JOB enables its hourly cron and names
 * the job for the Worker and the launch confirmation. The local site stays off.
 * To turn weather off, set this value to JOBS_OFF, launch again, and delete the
 * cron by hand: a launch leaves it there (docs/runbooks/launch.md, Weather).
 */
export const weatherActivation: WeatherActivation = WEATHER_JOB;
