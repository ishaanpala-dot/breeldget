import "server-only";
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const START_TIMEOUT_MS = 20_000;

/**
 * Runs Breeldget's own copy of the Ollama program, apart from any the user has open. That way
 * its cloud features are always off, and it uses the graphics chip, which it otherwise ignores
 * when that is built into the processor.
 */
export function createOllamaServer({ url, program }: { url: string; program: string | null }) {
  let child: ChildProcess | null = null;
  let starting: Promise<boolean> | null = null;

  const isUp = () =>
    fetch(`${url}/api/version`, { signal: AbortSignal.timeout(2_000) }).then(
      (response) => response.ok,
      () => false,
    );

  async function start(): Promise<boolean> {
    // One left over from a Breeldget that was closed abruptly is as good as a new one.
    if (await isUp()) return true;
    if (!program || !fs.existsSync(program)) return false;
    child = spawn(program, ["serve"], {
      cwd: path.dirname(program),
      shell: false,
      stdio: "ignore",
      windowsHide: true,
      env: {
        ...process.env,
        OLLAMA_HOST: new URL(url).host,
        OLLAMA_IGPU_ENABLE: "1",
        OLLAMA_NO_CLOUD: "1",
      },
    });
    let stopped = false;
    child.on("error", () => (stopped = true));
    child.on("exit", () => (stopped = true));
    process.once("exit", () => child?.kill());
    const deadline = Date.now() + START_TIMEOUT_MS;
    while (!stopped && Date.now() < deadline) {
      if (await isUp()) return true;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return false;
  }

  /** Starts it if needed. Returns whether it can be used. */
  return function ensureRunning(): Promise<boolean> {
    starting ??= start().finally(() => (starting = null));
    return starting;
  };
}
