"use client";

import { useMemo, useState } from "react";
import {
  CaretDown,
  CaretRight,
  ClockCounterClockwise,
  MagnifyingGlass,
  ShieldWarning,
  TelegramLogo,
} from "@phosphor-icons/react";
import { formatISTDateTime } from "@/lib/domain/dates";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { cn, formatLabel } from "@/lib/utils";
import type {
  ActionLog,
  Approval,
  NotificationLog,
} from "@/lib/domain/types";
import {
  Badge,
  Card,
  EmptyState,
  Input,
  PaginationControls,
  SegmentedTabs,
  Select,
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
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 160);
  const [channelFilter, setChannelFilter] = useState("all");
  const [expandedActionId, setExpandedActionId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const filteredActions = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return actionLogs.filter((log) => {
      if (channelFilter !== "all" && log.actor_channel !== channelFilter) {
        return false;
      }
      if (q) {
        return (
          log.action_name.toLowerCase().includes(q) ||
          (log.entity_type ?? "").toLowerCase().includes(q) ||
          (log.error_message ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [actionLogs, debouncedSearch, channelFilter]);

  const filteredNotifications = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return notificationLogs;
    return notificationLogs.filter(
      (n) =>
        n.body_preview.toLowerCase().includes(q) ||
        (n.recipient_telegram_chat_id ?? "").toLowerCase().includes(q) ||
        n.status.toLowerCase().includes(q)
    );
  }, [notificationLogs, debouncedSearch]);

  const safeActionPage = Math.min(
    page,
    Math.max(1, Math.ceil(filteredActions.length / pageSize))
  );
  const pagedActions = filteredActions.slice(
    (safeActionPage - 1) * pageSize,
    safeActionPage * pageSize
  );

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="heading-4 text-white">Activity and Audit Trail</h1>
        <p className="body-6 text-neutral-400">
          Immutable log of user actions, AI tool calls, Telegram events, and
          owner approvals formatted in IST.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs<TabKey>
          value={tab}
          onChange={(next) => {
            setTab(next);
            setPage(1);
          }}
          items={[
            {
              value: "actions",
              label: "Action Logs",
              count: actionLogs.length,
              icon: <ClockCounterClockwise size={14} />,
            },
            {
              value: "notifications",
              label: "Telegram & Alerts",
              count: notificationLogs.length,
              icon: <TelegramLogo size={14} />,
            },
            {
              value: "approvals",
              label: "Approvals",
              count: approvals.length,
              icon: <ShieldWarning size={14} />,
            },
          ]}
        />
      </div>

      {tab !== "approvals" ? (
        <Card className="flex flex-wrap items-center gap-3 p-3">
          <div className="relative min-w-[200px] flex-1">
            <MagnifyingGlass
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500"
            />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Filter audit logs by action, entity, or message..."
              className="pl-9"
            />
          </div>
          {tab === "actions" ? (
            <div className="w-44">
              <Select
                aria-label="Filter channel"
                value={channelFilter}
                onChange={(e) => {
                  setChannelFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All Channels</option>
                <option value="web">Web</option>
                <option value="ai_assistant">AI Assistant</option>
                <option value="telegram">Telegram</option>
                <option value="n8n">n8n</option>
                <option value="system">System</option>
              </Select>
            </div>
          ) : null}
        </Card>
      ) : null}

      {tab === "actions" ? (
        filteredActions.length === 0 ? (
          <EmptyState
            icon={<ClockCounterClockwise size={20} />}
            title="No actions match filter"
            description="Operations performed via web dashboard, AI Assistant, Telegram, or n8n will appear here."
          />
        ) : (
          <div className="space-y-4">
            <Card className="space-y-3">
              {pagedActions.map((log) => {
                const expanded = expandedActionId === log.id;
                const dotTone =
                  log.status === "success"
                    ? "bg-emerald-400"
                    : log.status === "pending_approval"
                      ? "bg-amber-400"
                      : "bg-red-400";

                return (
                  <SurfaceTile key={log.id} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedActionId(expanded ? null : log.id)
                        }
                        className="flex min-w-0 items-start gap-2.5 text-left cursor-pointer"
                      >
                        <span
                          className={cn(
                            "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                            dotTone
                          )}
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {expanded ? (
                              <CaretDown
                                size={12}
                                className="text-neutral-400"
                              />
                            ) : (
                              <CaretRight
                                size={12}
                                className="text-neutral-400"
                              />
                            )}
                            <span className="font-mono text-xs text-white">
                              {log.action_name}
                            </span>
                            <Badge tone="neutral">
                              {formatLabel(log.actor_channel)}
                            </Badge>
                            {log.entity_type ? (
                              <Badge tone="blue">
                                {formatLabel(log.entity_type)}
                              </Badge>
                            ) : null}
                          </div>
                          <p className="caption-5 text-neutral-400">
                            {formatISTDateTime(log.created_at)}
                            {log.error_message ? ` · ${log.error_message}` : ""}
                          </p>
                        </div>
                      </button>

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
                    </div>

                    {expanded ? (
                      <pre className="overflow-x-auto rounded-lg border border-[#313131] bg-[#181818] p-2.5 font-mono text-xs text-neutral-300">
                        {JSON.stringify(
                          {
                            entityId: log.entity_id,
                            inputSummary: log.input_summary,
                            outputSummary: log.output_summary,
                          },
                          null,
                          2
                        )}
                      </pre>
                    ) : null}
                  </SurfaceTile>
                );
              })}
            </Card>

            <PaginationControls
              page={safeActionPage}
              totalItems={filteredActions.length}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          </div>
        )
      ) : null}

      {tab === "notifications" ? (
        filteredNotifications.length === 0 ? (
          <EmptyState
            icon={<TelegramLogo size={20} />}
            title="No notification dispatches logged"
            description="Outgoing Telegram notifications, replies, and reminder dispatches are tracked here."
          />
        ) : (
          <Card className="space-y-2">
            {filteredNotifications.map((item) => (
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
                    <Badge
                      tone={item.delivery_mode === "live" ? "green" : "amber"}
                    >
                      {item.delivery_mode === "live"
                        ? "Live Bot API"
                        : "Mock Mode"}
                    </Badge>
                    <Badge tone="neutral">
                      {formatLabel(item.message_type)}
                    </Badge>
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
            description="Restricted actions such as quotations, discounts, permanent deletions, and permission changes route here."
          />
        ) : (
          <Card className="space-y-3">
            {approvals.map((app) => (
              <SurfaceTile key={app.id} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <p className="body-4 text-white">{app.title}</p>
                    <Badge tone="amber">{formatLabel(app.action_type)}</Badge>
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
                  <span className="caption-5 text-neutral-500">
                    Created {formatISTDateTime(app.created_at)}
                    {app.decision_note ? ` · Note: ${app.decision_note}` : ""}
                  </span>
                  {isOwner && app.status === "pending" ? (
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
