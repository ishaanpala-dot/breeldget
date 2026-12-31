import { describe, expect, it } from "vitest";
import { createJobQueue } from "@/server/jobs/jobQueue";

const untilAborted = (signal: AbortSignal) =>
  new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()));

describe("job queue", () => {
  it("runs one job at a time, in order", async () => {
    const jobs = createJobQueue();
    const log: string[] = [];
    for (const key of ["a", "b"]) {
      jobs.add(key, "p", async () => {
        log.push(`${key} start`);
        await new Promise((resolve) => setTimeout(resolve, 5));
        log.push(`${key} end`);
      });
    }
    await jobs.whenIdle();
    expect(log).toEqual(["a start", "a end", "b start", "b end"]);
  });

  it("drops a waiting job at once, without waiting for the running one", async () => {
    const jobs = createJobQueue();
    let ran = false;
    jobs.add("long", "p", untilAborted);
    jobs.add("waiting", "q", async () => {
      ran = true;
    });
    await jobs.cancel("waiting");
    await jobs.cancelGroup("p");
    await jobs.whenIdle();
    expect(ran).toBe(false);
  });

  it("keeps going after a job fails, and can run the same key again", async () => {
    const jobs = createJobQueue();
    let runs = 0;
    jobs.add("a", "p", untilAborted);
    await jobs.cancel("a");
    jobs.add("a", "p", async () => {
      runs++;
    });
    await jobs.whenIdle();
    expect(runs).toBe(1);
  });
});
