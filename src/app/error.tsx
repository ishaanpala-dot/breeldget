"use client";

import Link from "next/link";
import { Button, buttonClass } from "@/components/shared/Button";
import { StatusScreen } from "@/components/shared/StatusScreen";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <StatusScreen
      title="Something went wrong"
      action={
        <>
          <Button variant="primary" onClick={reset}>
            Try again
          </Button>
          <Link href="/" className={buttonClass("secondary")}>
            Go to projects
          </Link>
        </>
      }
    >
      <p>
        Breeldget couldn’t load this page. The terminal window running Breeldget shows the details.
      </p>
      {error.digest && <p className="text-ink-faint mt-2 font-mono text-xs">{error.digest}</p>}
    </StatusScreen>
  );
}
