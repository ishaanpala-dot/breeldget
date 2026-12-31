import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import net from "node:net";
import path from "node:path";
import { test as base } from "@playwright/test";
import { makeTempDir } from "../helpers/tempDir";

async function getFreePort(): Promise<number> {
  const probe = net.createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as net.AddressInfo;
  probe.close();
  await once(probe, "close");
  return port;
}

/** Runs the production build with its own data folder. Run `npm run build` first. */
export async function startServer(dataDir: string, env: Record<string, string> = {}) {
  const port = await getFreePort();
  const args = ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)];
  const child: ChildProcess = spawn(process.execPath, args, {
    env: {
      ...process.env,
      BREELDGET_DATA_DIR: dataDir,
      SPEECH_MODELS_DIR: path.resolve("data/models"),
      NEXT_TELEMETRY_DISABLED: "1",
      // Tests never start or use a real AI. Nothing listens here.
      OLLAMA_URL: "http://127.0.0.1:9",
      OLLAMA_PATH: "none",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout?.on("data", (chunk) => (output += chunk));
  child.stderr?.on("data", (chunk) => (output += chunk));

  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20_000;
  for (;;) {
    if (child.exitCode !== null || Date.now() > deadline) {
      child.kill();
      throw new Error(`Breeldget didn't start:\n${output}`);
    }
    if (
      await fetch(`${url}/help`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return {
    url,
    async stop() {
      if (child.exitCode !== null) return;
      const exited = once(child, "exit");
      child.kill();
      await exited;
    },
  };
}

type Server = Awaited<ReturnType<typeof startServer>>;

/**
 * Gives each worker its own server and data, and fails a test on any browser error. A file
 * that needs a server nobody else has used can ask with `test.use({ serverName: "..." })`.
 */
export const test = base.extend<
  { browserErrors: string[] },
  { server: Server; serverName: string }
>({
  serverName: ["shared", { scope: "worker", option: true }],
  server: [
    // Depending on the name makes Playwright start a new worker, and so a new server, for it.
    async ({ serverName }, use) => {
      const temp = makeTempDir(serverName);
      const server = await startServer(temp.dir);
      await use(server);
      await server.stop();
      temp.remove();
    },
    { scope: "worker" },
  ],
  baseURL: async ({ server }, use) => use(server.url),
  browserErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on(
        "console",
        (message) =>
          message.type() === "error" && errors.push(`${message.text()} ${message.location().url}`),
      );
      await use(errors);
      base.expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
