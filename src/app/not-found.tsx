import Link from "next/link";
import { buttonClass } from "@/components/shared/Button";
import { StatusScreen } from "@/components/shared/StatusScreen";

export default function NotFound() {
  return (
    <StatusScreen
      title="Page not found"
      action={
        <Link href="/" className={buttonClass("primary")}>
          Go to projects
        </Link>
      }
    >
      This page or project doesn’t exist. The project may have been deleted.
    </StatusScreen>
  );
}
