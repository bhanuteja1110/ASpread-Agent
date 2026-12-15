"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X } from "@phosphor-icons/react";
import { safeFetchJson } from "@/lib/http/client";
import { Button } from "@/components/ui/primitives";
import { useToast } from "@/components/ui/overlays";

export function ApprovalDecisionButtons({ approvalId }: { approvalId: string }) {
  const router = useRouter();
  const { notify } = useToast();
  const [loading, setLoading] = useState<"approved" | "rejected" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submitDecision(decision: "approved" | "rejected") {
    if (loading) return;
    setLoading(decision);
    setError(null);
    try {
      const result = await safeFetchJson(`/api/approvals/${approvalId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      if (!result.ok) {
        const msg = result.error ?? "Could not record approval decision.";
        setError(msg);
        notify({ tone: "error", title: "Approval action failed", description: msg });
        return;
      }
      notify({
        tone: "success",
        title: decision === "approved" ? "Request approved" : "Request rejected",
      });
      router.refresh();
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
          onClick={() => void submitDecision("approved")}
        >
          <Check size={14} weight="bold" />
          {loading === "approved" ? "Approving..." : "Approve"}
        </Button>
        <Button
          size="sm"
          variant="danger"
          disabled={loading !== null}
          onClick={() => void submitDecision("rejected")}
        >
          <X size={14} weight="bold" />
          {loading === "rejected" ? "Rejecting..." : "Reject"}
        </Button>
      </div>
      {error ? <p className="caption-5 text-red-300">{error}</p> : null}
    </div>
  );
}
