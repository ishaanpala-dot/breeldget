import type { Metadata } from "next";

export const metadata: Metadata = { title: "Help" };

const SHORTCUTS = [
  ["[", "Show or hide the media panel"],
  ["]", "Show or hide the inspector"],
  ["G", "Show or hide the safe area guide"],
  ["Enter", "Save a new project name"],
  ["Esc", "Cancel renaming, or close a dialog or panel"],
];

export default function HelpPage() {
  return (
    <>
      <h1 className="text-lg font-semibold">Help</h1>
      <h2 className="mt-6 font-semibold">Editor shortcuts</h2>
      <dl className="border-line mt-2 max-w-lg border-t">
        {SHORTCUTS.map(([keys, action]) => (
          <div key={keys} className="border-line grid grid-cols-[5rem_1fr] border-b py-2">
            <dt>
              <kbd className="border-line-strong bg-raised rounded border px-1.5 py-0.5 font-mono text-xs">
                {keys}
              </kbd>
            </dt>
            <dd className="text-ink-soft">{action}</dd>
          </div>
        ))}
      </dl>
      <h2 className="mt-6 font-semibold">What works today</h2>
      <p className="text-ink-soft mt-2 max-w-prose">
        You can create, rename, archive and delete projects, and choose each one’s platform, canvas
        and frame rate. Changes save on their own. You can import video, images, audio and reference
        videos, and play them. Editing, AI and export are coming soon.
      </p>
    </>
  );
}
