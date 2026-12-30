const TRACKS = ["Video", "Captions", "Audio"];
const RULER_SECONDS = 90;
const PIXELS_PER_SECOND = 24;
const LABEL_EVERY_SECONDS = 5;

const formatSeconds = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export function TimelinePanel() {
  const marks = Array.from({ length: RULER_SECONDS / LABEL_EVERY_SECONDS }, (_, index) => ({
    seconds: index * LABEL_EVERY_SECONDS,
    left: index * LABEL_EVERY_SECONDS * PIXELS_PER_SECOND,
  }));

  return (
    <section aria-label="Timeline" className="border-line bg-panel relative z-10 shrink-0 border-t">
      <p className="border-line text-ink-soft border-b px-4 py-2">
        The timeline is empty. Adding clips is coming soon.
      </p>
      {/* Focusable so the ruler can be scrolled with the arrow keys. */}
      <div role="group" aria-label="Timeline tracks" tabIndex={0} className="overflow-x-auto">
        <div style={{ width: 96 + RULER_SECONDS * PIXELS_PER_SECOND }}>
          <div className="border-line flex h-6 border-b" aria-hidden>
            <div className="border-line bg-panel sticky left-0 z-10 w-24 shrink-0 border-r" />
            <div className="text-ink-faint relative flex-1 font-mono text-[11px]">
              {marks.map(({ seconds, left }) => (
                <span
                  key={seconds}
                  className="border-line-strong absolute inset-y-0 border-l pl-1 leading-6"
                  style={{ left }}
                >
                  {formatSeconds(seconds)}
                </span>
              ))}
            </div>
          </div>
          {TRACKS.map((track) => (
            <div key={track} className="border-line flex h-11 border-b last:border-b-0">
              <div className="border-line bg-panel text-ink-soft sticky left-0 z-10 flex w-24 shrink-0 items-center border-r px-3">
                {track}
              </div>
              <div className="bg-canvas flex-1" />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
