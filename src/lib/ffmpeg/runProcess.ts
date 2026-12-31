import "server-only";
import { spawn } from "node:child_process";
import { AppError } from "@/server/errors";

const STDERR_LIMIT = 8_000;
const STDOUT_LIMIT = 5_000_000;

export class ProcessError extends Error {
  constructor(
    readonly command: string,
    readonly exitCode: number | null,
    /** The end of the program's error output, for diagnosis only. */
    readonly details: string,
  ) {
    super(`${command} stopped with exit code ${exitCode}`);
    this.name = "ProcessError";
  }
}

/** Runs a program with an argument list. No shell is involved, so nothing needs escaping. */
export function runProcess(
  command: string,
  args: string[],
  options: {
    cwd?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
    onStdout?: (text: string) => void;
  } = {},
): Promise<string> {
  const { cwd, signal, timeoutMs, onStdout } = options;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const child = spawn(command, args, {
      cwd,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const stop = () => child.kill("SIGKILL");
    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          stop();
        }, timeoutMs)
      : undefined;
    signal?.addEventListener("abort", stop, { once: true });
    const cleanUp = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    };

    child.stdout.setEncoding("utf8").on("data", (text: string) => {
      if (onStdout) onStdout(text);
      else if (stdout.length < STDOUT_LIMIT) stdout += text;
    });
    child.stderr.setEncoding("utf8").on("data", (text: string) => {
      stderr = (stderr + text).slice(-STDERR_LIMIT);
    });
    child.on("error", (error: NodeJS.ErrnoException) => {
      cleanUp();
      if (error.code !== "ENOENT") return reject(error);
      reject(
        new AppError(
          "unavailable",
          "Breeldget can’t find FFmpeg. If you just installed it, close this terminal, open a new one and start Breeldget again. The README explains how to install it.",
          { cause: error },
        ),
      );
    });
    // "close" rather than "exit": the program's files are released and its output is complete.
    child.on("close", (exitCode) => {
      cleanUp();
      if (signal?.aborted) reject(signal.reason);
      else if (exitCode === 0) resolve(stdout);
      else reject(new ProcessError(command, exitCode, timedOut ? "Timed out" : stderr));
    });
  });
}
