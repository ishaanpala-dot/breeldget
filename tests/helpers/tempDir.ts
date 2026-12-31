import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Tests always use a throwaway folder, never the real `data` folder. */
export function makeTempDir(name = "test") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `breeldget-${name}-`));
  return {
    dir,
    remove: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }),
  };
}
