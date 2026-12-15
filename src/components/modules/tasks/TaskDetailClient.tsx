"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChatCenteredText, PaperPlaneRight } from "@phosphor-icons/react";
import { formatISTDateTime } from "@/lib/domain/dates";
import { safeFetchJson } from "@/lib/http/client";
import { formatLabel } from "@/lib/utils";
import type {
  Task,
  TaskAssignee,
  TaskComment,
  TaskPriority,
  TaskStatus,
} from "@/lib/domain/types";
import type { TeamOption } from "@/lib/db/team-lookup";
import {
  Badge,
  Button,
  Card,
  FieldError,
  InlineAlert,
  Input,
  Select,
  SurfaceTile,
  Textarea,
} from "@/components/ui/primitives";
import { useToast } from "@/components/ui/overlays";

const STATUSES: TaskStatus[] = [
  "todo",
  "in_progress",
  "in_review",
  "blocked",
  "done",
];

const PRIORITIES: TaskPriority[] = ["low", "medium", "high", "urgent"];

export function TaskDetailClient({
  initialTask,
  initialAssignees,
  initialComments,
  team,
  canReassign,
}: {
  initialTask: Task;
  initialAssignees: TaskAssignee[];
  initialComments: TaskComment[];
  team: TeamOption[];
  canReassign: boolean;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [task, setTask] = useState(initialTask);
  const [comments, setComments] = useState(initialComments);
  const [status, setStatus] = useState<TaskStatus>(initialTask.status);
  const [priority, setPriority] = useState<TaskPriority>(initialTask.priority);
  const [primaryAssigneeId, setPrimaryAssigneeId] = useState(
    initialTask.primary_assignee_id ?? ""
  );
  const [blockerReason, setBlockerReason] = useState(
    initialTask.blocker_reason ?? ""
  );
  const [commentBody, setCommentBody] = useState("");
  const [commentError, setCommentError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [postingComment, setPostingComment] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const teamMap = useMemo(
    () => new Map(team.map((m) => [m.userId, m.fullName])),
    [team]
  );

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(null);
    setSavedNotice(null);
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        status,
        priority,
        blockerReason: blockerReason.trim() || null,
      };
      if (canReassign) {
        payload.primaryAssigneeId = primaryAssigneeId || null;
      }

      const result = await safeFetchJson<{ task?: Task }>(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!result.ok || !result.data?.task) {
        setError(result.error ?? "Failed to update task.");
        return;
      }
      setTask(result.data.task);
      setSavedNotice("Task updated.");
      notify({ tone: "success", title: "Task saved" });
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  async function handleAddComment(event: FormEvent) {
    event.preventDefault();
    if (postingComment) return;
    setError(null);
    setCommentError(null);
    if (!commentBody.trim()) {
      setCommentError("Write a comment before posting.");
      return;
    }
    setPostingComment(true);
    try {
      const result = await safeFetchJson<{ comment?: TaskComment }>(
        `/api/tasks/${task.id}/comments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: commentBody.trim() }),
        }
      );
      if (!result.ok || !result.data?.comment) {
        setError(result.error ?? "Failed to post comment.");
        return;
      }
      setComments((prev) => [...prev, result.data!.comment!]);
      setCommentBody("");
      notify({ tone: "success", title: "Comment posted" });
      router.refresh();
    } finally {
      setPostingComment(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Link
          href="/tasks"
          className="caption-4 inline-flex items-center gap-1.5 text-neutral-400 hover:text-white"
        >
          <ArrowLeft size={14} />
          Back to Tasks
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="heading-4 text-white">{task.title}</h1>
          <Badge tone="blue">{formatLabel(task.status)}</Badge>
        </div>
        <p className="body-6 text-neutral-400">
          Due {formatISTDateTime(task.due_at)} · Collaborators:{" "}
          {initialAssignees.length > 0
            ? initialAssignees
                .map((a) => teamMap.get(a.user_id) ?? "Member")
                .join(", ")
            : "None"}
        </p>
      </div>

      {error ? <InlineAlert tone="error" message={error} /> : null}
      {savedNotice ? <InlineAlert tone="success" message={savedNotice} /> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <h2 className="title-3 text-white">Task Controls</h2>
          {task.description ? (
            <SurfaceTile>
              <p className="body-6 text-neutral-300">{task.description}</p>
            </SurfaceTile>
          ) : null}

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Status
                </label>
                <Select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TaskStatus)}
                >
                  {STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {formatLabel(st)}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Priority
                </label>
                <Select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                >
                  {PRIORITIES.map((pr) => (
                    <option key={pr} value={pr}>
                      {formatLabel(pr)}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {canReassign ? (
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Primary Assignee
                </label>
                <Select
                  value={primaryAssigneeId}
                  onChange={(e) => setPrimaryAssigneeId(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {team.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.fullName}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null}

            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Blocker Reason (If Blocked)
              </label>
              <Input
                value={blockerReason}
                onChange={(e) => setBlockerReason(e.target.value)}
                placeholder="Waiting for client asset approval..."
              />
            </div>

            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </form>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <ChatCenteredText size={18} className="text-blue-400" />
            <h2 className="title-3 text-white">Task Comments</h2>
          </div>

          <div className="space-y-2 max-h-80 overflow-y-auto">
            {comments.length === 0 ? (
              <p className="body-6 text-neutral-400">
                No comments posted on this task yet.
              </p>
            ) : (
              comments.map((comment) => (
                <SurfaceTile key={comment.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="caption-3 text-white">
                      {teamMap.get(comment.author_user_id) ?? "Studio Member"}
                    </span>
                    <span className="caption-5 text-neutral-400">
                      {formatISTDateTime(comment.created_at)}
                    </span>
                  </div>
                  <p className="body-6 text-neutral-300">{comment.body}</p>
                </SurfaceTile>
              ))
            )}
          </div>

          <form noValidate onSubmit={handleAddComment} className="space-y-2">
            <div>
              <Textarea
                rows={2}
                required
                aria-invalid={Boolean(commentError)}
                value={commentBody}
                onChange={(e) => {
                  setCommentError(null);
                  setCommentBody(e.target.value);
                }}
                placeholder="Post a progress update or handoff note..."
              />
              <FieldError message={commentError} />
            </div>
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              disabled={postingComment}
            >
              <PaperPlaneRight size={14} />
              {postingComment ? "Posting..." : "Add Comment"}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
