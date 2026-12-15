"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "@phosphor-icons/react";
import { Button } from "@/components/ui/primitives";

export function ApprovalDecisionButtons({ approvalId }: { approvalId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState<"approved" | "rejected" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submitDecision(decision: "approved" | "rejected") {
    setLoading(decision);
    setError(null);
    try {
      const response = await fetch(`/api/approvals/${approvalId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error ?? "Could not record approval decision.");
        return;
      }
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setLoading(null);
    }
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="primary"
          disabled={loading !== null}
          onClick={() => submitDecision("approved")}
        >
          <Check size={14} weight="bold" />
          {loading === "approved" ? "Approving..." : "Approve"}
        </Button>
        <Button
          size="sm"
          variant="danger"
          disabled={loading !== null}
          onClick={() => submitDecision("rejected")}
        >
          <X size={14} weight="bold" />
          {loading === "rejected" ? "Rejecting..." : "Reject"}
        </Button>
      </div>
      {error ? <p className="caption-5 text-red-300">{error}</p> : null}
    </div>
  );
}
