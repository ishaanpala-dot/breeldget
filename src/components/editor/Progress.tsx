/** A thin progress bar. With no value yet, it pulses instead of showing a made-up amount. */
export function Progress({ label, value }: { label: string; value: number | null }) {
  return (
    <progress
      aria-label={label}
      value={value ?? undefined}
      max={1}
      className={`bg-line-strong [&::-moz-progress-bar]:bg-accent [&::-webkit-progress-bar]:bg-line-strong [&::-webkit-progress-value]:bg-accent mt-1 block h-1 w-full appearance-none overflow-hidden rounded ${value === null ? "animate-pulse" : ""}`}
    />
  );
}
