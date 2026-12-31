import type { Metadata } from "next";
import path from "node:path";
import { getEnv } from "@/lib/config/env";
import { getContainer } from "@/server/container";

export const metadata: Metadata = { title: "Settings" };
// Read the settings of the running app, not of the machine that built it.
export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const env = getEnv();
  const { planner, tools, transcriber } = await getContainer();
  const [ffmpeg, speechProblem, aiProblem] = await Promise.all([
    tools.getVersion(),
    transcriber.getProblem(),
    planner.getProblem(),
  ]);
  const rows = [
    ["Data folder", path.resolve(env.BREELDGET_DATA_DIR)],
    ["Largest file to import", `${env.MAX_UPLOAD_MB.toLocaleString("en")} MB`],
    ["Longest video to import", `${Math.round(env.MAX_MEDIA_DURATION_SECONDS / 60)} minutes`],
    ["FFmpeg", ffmpeg ? `Found (${ffmpeg})` : "Not found. Importing media needs it."],
    ["Speech recognition", speechProblem ?? "Ready. It runs on this computer."],
    ["AI editing", aiProblem ?? `Ready, using ${planner.model}. It runs on this computer.`],
    ["Outside services", "None. Breeldget sends nothing off this computer."],
  ];
  return (
    <>
      <h1 className="text-lg font-semibold">Settings</h1>
      <dl className="border-line mt-6 border-t">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="border-line grid gap-1 border-b py-3 sm:grid-cols-[14rem_1fr] sm:gap-4"
          >
            <dt className="text-ink-soft">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-ink-soft mt-4 max-w-prose">
        To change these, copy <code>.env.example</code> to <code>.env.local</code>, edit it, and
        restart Breeldget. Changing the data folder doesn’t move existing projects.
      </p>
    </>
  );
}
