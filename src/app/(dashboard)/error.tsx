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
    console.error("[ASpread Workspace Error]", error.message);
  }, [error]);

  return (
    <div className="flex min-h-[50vh] items-center justify-center p-4">
      <Card className="w-full max-w-md space-y-4">
        <div className="flex items-center gap-2 text-red-400">
          <WarningCircle size={20} weight="fill" />
          <h1 className="title-2 text-white">Unable to load this view</h1>
        </div>
        <div className="space-y-1">
          <p className="body-6 text-neutral-300">
            Something interrupted loading this section. Retry below or return to
            your overview.
          </p>
          {error.digest ? (
            <p className="caption-5 font-mono text-neutral-500">
              Reference: {error.digest}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" size="sm" onClick={reset}>
            Try Again
          </Button>
          <Link
            href="/"
            className={buttonClasses({ variant: "secondary", size: "sm" })}
          >
            Back to Overview
          </Link>
        </div>
      </Card>
    </div>
  );
}
