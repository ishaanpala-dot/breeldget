"use client";

import "./globals.css";
import { Button } from "@/components/shared/Button";
import { StatusScreen } from "@/components/shared/StatusScreen";

export default function GlobalError({ reset }: { reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <StatusScreen
          title="Breeldget couldn’t start"
          action={
            <Button variant="primary" onClick={reset}>
              Try again
            </Button>
          }
        >
          The terminal window running Breeldget shows the details.
        </StatusScreen>
      </body>
    </html>
  );
}
