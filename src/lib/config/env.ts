import "server-only";
import { type Env, parseEnv } from "./envSchema";

let cached: Env | undefined;

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}
