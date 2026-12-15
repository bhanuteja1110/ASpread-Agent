"use client";

import { useState } from "react";
import {
  ClockCounterClockwise,
  ShieldWarning,
  TelegramLogo,
} from "@phosphor-icons/react";
import { formatISTDateTime } from "@/lib/domain/dates";
import { formatLabel } from "@/lib/utils";
import type {
  ActionLog,
  Approval,
  NotificationLog,
} from "@/lib/domain/types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  SurfaceTile,
} from "@/components/ui/primitives";
import { ApprovalDecisionButtons } from "@/components/modules/overview/ApprovalDecisionButtons";

type TabKey = "actions" | "notifications" | "approvals";

export function ActivityClient({
  actionLogs,
  notificationLogs,
  approvals,
  isOwner,
}: {
  actionLogs: ActionLog[];
  notificationLogs: NotificationLog[];
  approvals: Approval[];
  isOwner: boolean;
}) {
  const [tab, setTab] = useState<TabKey>("actions");

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="heading-4 text-white">Activity and Audit Trail</h1>
        <p className="body-6 text-neutral-400">
          Immutable log of user actions, AI tool calls, Telegram events, and
          owner approvals formatted in IST.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant={tab === "actions" ? "primary" : "secondary"}
          onClick={() => setTab("actions")}
        >
          <ClockCounterClockwise size={15} />
          Action Logs ({actionLogs.length})
        </Button>
        <Button
          size="sm"
          variant={tab === "notifications" ? "primary" : "secondary"}
          onClick={() => setTab("notifications")}
        >
          <TelegramLogo size={15} />
          Telegram and Alerts ({notificationLogs.length})
        </Button>
        <Button
          size="sm"
          variant={tab === "approvals" ? "primary" : "secondary"}
          onClick={() => setTab("approvals")}
        >
          <ShieldWarning size={15} />
          Approvals ({approvals.length})
        </Button>
      </div>

      {tab === "actions" ? (
        actionLogs.length === 0 ? (
          <EmptyState
            icon={<ClockCounterClockwise size={20} />}
            title="No actions recorded"
            description="Operations performed via web dashboard, AI Assistant, Telegram, or n8n will appear here."
          />
        ) : (
          <Card className="space-y-2">
            {actionLogs.map((log) => (
              <SurfaceTile
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-white">
                      {log.action_name}
                    </span>
                    <Badge tone="neutral">{formatLabel(log.actor_channel)}</Badge>
                    {log.entity_type ? (
                      <Badge tone="blue">{formatLabel(log.entity_type)}</Badge>
                    ) : null}
                  </div>
                  <p className="caption-5 text-neutral-400">
                    {formatISTDateTime(log.created_at)}
                    {log.error_message ? ` · ${log.error_message}` : ""}
                  </p>
                </div>

                <Badge
                  tone={
                    log.status === "success"
                      ? "green"
                      : log.status === "pending_approval"
                        ? "amber"
                        : "red"
                  }
                >
                  {formatLabel(log.status)}
                </Badge>
              </SurfaceTile>
            ))}
          </Card>
        )
      ) : null}

      {tab === "notifications" ? (
        notificationLogs.length === 0 ? (
          <EmptyState
            icon={<TelegramLogo size={20} />}
            title="No notification dispatches logged"
            description="Outgoing Telegram notifications, replies, and reminder dispatches are tracked here."
          />
        ) : (
          <Card className="space-y-2">
            {notificationLogs.map((item) => (
              <SurfaceTile
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="body-5 text-white">
                      {item.recipient_telegram_chat_id
                        ? `Chat ID ${item.recipient_telegram_chat_id}`
                        : "In App User"}
                    </span>
                    <Badge tone={item.delivery_mode === "live" ? "green" : "amber"}>
                      {item.delivery_mode === "live" ? "Live Bot API" : "Mock Mode"}
                    </Badge>
                    <Badge tone="neutral">{formatLabel(item.message_type)}</Badge>
                  </div>
                  <p className="body-6 text-neutral-300">{item.body_preview}</p>
                  <p className="caption-5 text-neutral-400">
                    {formatISTDateTime(item.created_at)}
                    {item.error_message ? ` · ${item.error_message}` : ""}
                  </p>
                </div>

                <Badge
                  tone={
                    item.status === "delivered" ||
                    item.status === "read" ||
                    item.status === "sent"
                      ? "green"
                      : item.status === "simulated_mock"
                        ? "amber"
                        : "red"
                  }
                >
                  {formatLabel(item.status)}
                </Badge>
              </SurfaceTile>
            ))}
          </Card>
        )
      ) : null}

      {tab === "approvals" ? (
        approvals.length === 0 ? (
          <EmptyState
            icon={<ShieldWarning size={20} />}
            title="No approval requests"
            description="Sensitive requests such as quotations, discounts, financial commitments, deletions, and role changes appear here."
          />
        ) : (
          <Card className="space-y-3">
            {approvals.map((app) => (
              <SurfaceTile key={app.id} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="body-4 text-white">{app.title}</span>
                    <Badge tone="blue">{formatLabel(app.action_type)}</Badge>
                  </div>
                  <Badge
                    tone={
                      app.status === "approved"
                        ? "green"
                        : app.status === "rejected"
                          ? "red"
                          : "amber"
                    }
                  >
                    {formatLabel(app.status)}
                  </Badge>
                </div>
                <p className="body-6 text-neutral-300">{app.description}</p>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="caption-5 text-neutral-400">
                    Created {formatISTDateTime(app.created_at)}
                    {app.decided_at
                      ? ` · Decided ${formatISTDateTime(app.decided_at)}`
                      : ""}
                  </span>
                  {app.status === "pending" && isOwner ? (
                    <ApprovalDecisionButtons approvalId={app.id} />
                  ) : null}
                </div>
              </SurfaceTile>
            ))}
          </Card>
        )
      ) : null}
    </div>
  );
}
