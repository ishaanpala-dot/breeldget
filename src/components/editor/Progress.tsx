/** A thin progress bar. With no value yet, it pulses instead of showing a made-up amount. */
export function Progress({ label, value }: { label: string; value: number | null }) {
  return (
    <progress
      aria-label={label}
      value={value ?? undefined}
      max={1}
      className={`accent-accent mt-1 block h-1 w-full ${value === null ? "animate-pulse" : ""}`}
    />
  );
}
