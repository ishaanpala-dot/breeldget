import type { AiNotes } from "@/features/ai/schema";

/** What the AI was asked for, and what to check before posting. */
export function AiSummary({ brief, ai }: { brief: string; ai: AiNotes }) {
  return (
    <section aria-label="About this AI edit" className="border-line mb-5 border-b pb-5">
      <h2 className="font-semibold">About this AI edit</h2>
      <p className="text-ink-soft mt-1">Select a clip to see why the AI chose it.</p>
      {ai.warnings.length > 0 && (
        <>
          <h3 className="text-accent mt-4">Worth checking</h3>
          <ul className="mt-1 grid gap-2">
            {ai.warnings.map((warning) => (
              <li key={warning} className="break-words">
                {warning}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3 className="text-ink-soft mt-4">You asked for</h3>
      <p className="mt-1 break-words whitespace-pre-wrap">{brief}</p>
      <p className="text-ink-faint mt-1">About {ai.targetMs / 1000} seconds</p>
      <p className="text-ink-faint mt-4 break-words">Made on this computer by {ai.model}</p>
    </section>
  );
}
