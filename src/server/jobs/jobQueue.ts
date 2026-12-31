import "server-only";

type Job = {
  key: string;
  group: string;
  controller: AbortController;
  run: (signal: AbortSignal) => Promise<void>;
  finish: () => void;
  finished: Promise<void>;
};

/**
 * Runs long work outside web requests, one job at a time so the computer stays usable.
 * It holds no lasting state: whoever adds a job records its outcome, and unfinished work
 * is added again at start.
 */
export function createJobQueue() {
  const waiting: Job[] = [];
  const active = new Map<string, Job>();
  let running = false;

  async function drain() {
    if (running) return;
    running = true;
    for (let job = waiting.shift(); job; job = waiting.shift()) {
      await job.run(job.controller.signal).catch((error: unknown) => {
        console.error("A background job failed unexpectedly.", error);
      });
      active.delete(job.key);
      job.finish();
    }
    running = false;
  }

  async function cancelWhere(matches: (job: Job) => boolean) {
    const jobs = [...active.values()].filter(matches);
    for (const job of jobs) {
      job.controller.abort(new Error("Cancelled"));
      const index = waiting.indexOf(job);
      if (index === -1) continue;
      // Not started yet, so there is nothing to wait for.
      waiting.splice(index, 1);
      active.delete(job.key);
      job.finish();
    }
    await Promise.all(jobs.map((job) => job.finished));
  }

  return {
    add(key: string, group: string, run: Job["run"]) {
      if (active.has(key)) return;
      const { promise: finished, resolve: finish } = Promise.withResolvers<void>();
      const job = { key, group, run, finish, finished, controller: new AbortController() };
      active.set(key, job);
      waiting.push(job);
      void drain();
    },
    /** Stops a job and waits until its program has exited and released its files. */
    cancel: (key: string) => cancelWhere((job) => job.key === key),
    cancelGroup: (group: string) => cancelWhere((job) => job.group === group),
    whenIdle: async () => {
      await Promise.all([...active.values()].map((job) => job.finished));
    },
  };
}

export type JobQueue = ReturnType<typeof createJobQueue>;
