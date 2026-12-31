CREATE TABLE `weather_forecasts` (
	`destination_id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`fetched_at` integer,
	`payload` text,
	`last_attempt_at` integer NOT NULL,
	`status` text NOT NULL,
	`failure_reason` text,
	FOREIGN KEY (`destination_id`) REFERENCES `destinations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "weather_forecasts_source" CHECK(length(trim("weather_forecasts"."source")) > 0),
	CONSTRAINT "weather_forecasts_status" CHECK("weather_forecasts"."status" IN ('ok', 'failed')),
	CONSTRAINT "weather_forecasts_last_attempt_at" CHECK(typeof("weather_forecasts"."last_attempt_at") = 'integer' AND "weather_forecasts"."last_attempt_at" > 0),
	CONSTRAINT "weather_forecasts_fetched_at" CHECK("weather_forecasts"."fetched_at" IS NULL OR (typeof("weather_forecasts"."fetched_at") = 'integer' AND "weather_forecasts"."fetched_at" > 0)),
	CONSTRAINT "weather_forecasts_payload" CHECK("weather_forecasts"."payload" IS NULL OR (json_valid("weather_forecasts"."payload") AND json_type("weather_forecasts"."payload") = 'object')),
	CONSTRAINT "weather_forecasts_payload_with_fetch" CHECK(("weather_forecasts"."payload" IS NULL) = ("weather_forecasts"."fetched_at" IS NULL)),
	CONSTRAINT "weather_forecasts_ok_has_forecast" CHECK("weather_forecasts"."status" <> 'ok' OR "weather_forecasts"."fetched_at" IS NOT NULL),
	CONSTRAINT "weather_forecasts_failed_has_reason" CHECK("weather_forecasts"."status" <> 'failed' OR coalesce(length(trim("weather_forecasts"."failure_reason")), 0) > 0),
	CONSTRAINT "weather_forecasts_fetch_not_after_attempt" CHECK("weather_forecasts"."fetched_at" IS NULL OR "weather_forecasts"."fetched_at" <= "weather_forecasts"."last_attempt_at")
);
