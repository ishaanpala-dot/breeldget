import type { Metadata } from "next";

export const metadata: Metadata = { title: "Help" };

const SHORTCUTS = [
  ["Space", "Play or pause"],
  ["← →", "Step one frame back or forward"],
  ["Home, End", "Go to the start or end"],
  ["S", "Split the clip at the playhead"],
  ["C", "Add a caption at the playhead"],
  ["Delete", "Delete the selected clip or caption"],
  ["Ctrl+Z", "Undo"],
  ["Ctrl+Shift+Z", "Redo"],
  ["N", "Turn snapping on or off"],
  ["[", "Show or hide the media panel"],
  ["]", "Show or hide the inspector"],
  ["G", "Show or hide the safe area guide"],
  ["Enter", "Save a new project name"],
  ["Esc", "Cancel renaming or a drag, or close a dialog or panel"],
];

export default function HelpPage() {
  return (
    <>
      <h1 className="text-lg font-semibold">Help</h1>
      <h2 className="mt-6 font-semibold">Editor shortcuts</h2>
      <dl className="border-line mt-2 max-w-lg border-t">
        {SHORTCUTS.map(([keys, action]) => (
          <div key={keys} className="border-line grid grid-cols-[8rem_1fr] border-b py-2">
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
        videos, and play them. You can arrange, trim and split footage on the timeline. You can add
        music with fades, and captions made from speech or typed by hand, and export the result as
        an MP4. Generate edit makes a first cut for you from a short description. It is saved beside
        your own edits, and you can change anything in it.
      </p>
    </>
  );
}
