"use client";

import { useEffect } from "react";
import Link from "next/link";
import { WarningCircle } from "@phosphor-icons/react";
import { Button, buttonClasses, Card } from "@/components/ui/primitives";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[ASpread Dashboard Error]", error.message);
  }, [error]);

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-4">
      <Card className="max-w-lg space-y-4">
        <div className="flex items-center gap-2 text-red-400">
          <WarningCircle size={22} />
          <h1 className="title-2 text-white">Unable to Load Workspace Section</h1>
        </div>
        <p className="body-6 text-neutral-300">
          {error.message ||
            "An unexpected operational error occurred while loading this page."}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" size="sm" onClick={reset}>
            Try Again
          </Button>
          <Link
            href="/"
            className={buttonClasses({ variant: "secondary", size: "sm" })}
          >
            Return to Overview
          </Link>
        </div>
      </Card>
    </div>
  );
}
