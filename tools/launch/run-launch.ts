// Entry point for pnpm launch:test|live|back.
// An inherited API token overrides every `cf` profile, so remove it before
// launch.ts loads any module or starts any child process.
import { stripTokens } from "./cf.ts";

stripTokens(process.env);

await import("./launch.ts");

export {};
