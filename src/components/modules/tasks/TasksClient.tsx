"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  ChatCenteredText,
  CheckSquare,
  Columns,
  ListBullets,
  MagnifyingGlass,
  PaperPlaneRight,
  Plus,
  Warning,
} from "@phosphor-icons/react";
import { formatISTDate, formatISTDateTime, isOverdue } from "@/lib/domain/dates";
import { safeFetchJson } from "@/lib/http/client";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { formatLabel } from "@/lib/utils";
import type {
  Project,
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
  EmptyState,
  FieldError,
  InlineAlert,
  Input,
  PaginationControls,
  SegmentedTabs,
  Select,
  SkeletonBlock,
  SurfaceTile,
  Textarea,
} from "@/components/ui/primitives";
import { SlideOverDrawer, useToast } from "@/components/ui/overlays";

const TASK_STATUSES: TaskStatus[] = [
  "todo",
  "in_progress",
  "in_review",
  "blocked",
  "done",
];

const TASK_PRIORITIES: TaskPriority[] = ["low", "medium", "high", "urgent"];

function taskStatusTone(status: TaskStatus) {
  if (status === "done") return "green";
  if (status === "blocked") return "red";
  if (status === "in_review") return "amber";
  if (status === "in_progress") return "blue";
  return "neutral";
}

function priorityTone(priority: TaskPriority) {
  if (priority === "urgent") return "red";
  if (priority === "high") return "amber";
  if (priority === "medium") return "blue";
  return "neutral";
}

export function TasksClient({
  initialTasks,
  projects,
  team,
  canCreateAndAssign,
}: {
  initialTasks: Task[];
  projects: Project[];
  team: TeamOption[];
  canCreateAndAssign: boolean;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [tasks, setTasks] = useState(initialTasks);
  const [viewMode, setViewMode] = useState<"list" | "board">("list");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 160);
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 12;

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Create Drawer state
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [projectId, setProjectId] = useState("");
  const [primaryAssigneeId, setPrimaryAssigneeId] = useState(
    team[0]?.userId ?? ""
  );
  const [extraAssigneeIds, setExtraAssigneeIds] = useState<string[]>([]);
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [dueAt, setDueAt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Quick Task Detail Drawer state
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [drawerComments, setDrawerComments] = useState<TaskComment[]>([]);
  const [drawerAssignees, setDrawerAssignees] = useState<TaskAssignee[]>([]);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerBlocker, setDrawerBlocker] = useState("");
  const [drawerStatus, setDrawerStatus] = useState<TaskStatus>("todo");
  const [drawerPriority, setDrawerPriority] = useState<TaskPriority>("medium");
  const [drawerAssigneeId, setDrawerAssigneeId] = useState("");
  const [drawerSaving, setDrawerSaving] = useState(false);
  const [commentBody, setCommentBody] = useState("");
  const [postingComment, setPostingComment] = useState(false);

  const teamMap = useMemo(
    () => new Map(team.map((m) => [m.userId, m.fullName])),
    [team]
  );
  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p.name])),
    [projects]
  );

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    return tasks.filter((t) => {
      if (statusFilter !== "all" && t.status !== statusFilter) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) {
        return false;
      }
      if (overdueOnly && !isOverdue(t.due_at, t.status)) return false;
      if (q) {
        return (
          t.title.toLowerCase().includes(q) ||
          (t.description ?? "").toLowerCase().includes(q) ||
          (t.blocker_reason ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tasks, debouncedSearch, statusFilter, priorityFilter, overdueOnly]);

  async function openTaskDrawer(task: Task) {
    setActiveTask(task);
    setDrawerStatus(task.status);
    setDrawerPriority(task.priority);
    setDrawerAssigneeId(task.primary_assignee_id ?? "");
    setDrawerBlocker(task.blocker_reason ?? "");
    setDrawerComments([]);
    setDrawerAssignees([]);
    setDrawerError(null);
    setDrawerLoading(true);
    const result = await safeFetchJson<{
      task?: Task;
      assignees?: TaskAssignee[];
      comments?: TaskComment[];
    }>(`/api/tasks/${task.id}`);
    setDrawerLoading(false);
    if (!result.ok) {
      setDrawerError(result.error ?? "Unable to load task details.");
      return;
    }
    if (result.data?.comments) setDrawerComments(result.data.comments);
    if (result.data?.assignees) setDrawerAssignees(result.data.assignees);
  }

  function toggleExtraAssignee(userId: string) {
    setExtraAssigneeIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId]
    );
  }

  function toggleSelected(taskId: string) {
    setSelectedIds((prev) =>
      prev.includes(taskId)
        ? prev.filter((id) => id !== taskId)
        : [...prev, taskId]
    );
  }

  async function handleCreateTask(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setTitleError(null);

    if (title.trim().length < 2) {
      setTitleError("Enter a task title with at least 2 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await safeFetchJson<{ task?: Task }>("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          projectId: projectId || null,
          primaryAssigneeId: primaryAssigneeId || null,
          assigneeIds: extraAssigneeIds,
          priority,
          dueAt: dueAt.trim() || null,
        }),
      });
      if (!result.ok || !result.data?.task) {
        if (result.fieldErrors.title) setTitleError(result.fieldErrors.title);
        setError(result.error ?? "Failed to create task.");
        return;
      }
      const created = result.data.task;
      setTasks((prev) => [created, ...prev]);
      setTitle("");
      setDescription("");
      setExtraAssigneeIds([]);
      setDueAt("");
      setShowCreate(false);
      notify({
        tone: "success",
        title: "Task created",
        description: created.title,
      });
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function quickStatusUpdate(taskId: string, nextStatus: TaskStatus) {
    if (updatingTaskId === taskId) return;
    setError(null);
    setUpdatingTaskId(taskId);
    const snapshot = tasks;
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, status: nextStatus } : t))
    );
    try {
      const result = await safeFetchJson<{ task?: Task }>(
        `/api/tasks/${taskId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      if (!result.ok || !result.data?.task) {
        setTasks(snapshot);
        const msg = result.error ?? "Could not update task status.";
        setError(msg);
        notify({ tone: "error", title: "Update failed", description: msg });
        return;
      }
      const updated = result.data.task;
      setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
      if (activeTask?.id === taskId) {
        setActiveTask(updated);
      }
      notify({
        tone: "success",
        title: `Moved to ${formatLabel(nextStatus)}`,
      });
      router.refresh();
    } finally {
      setUpdatingTaskId(null);
    }
  }

  async function handleBulkStatus(nextStatus: TaskStatus) {
    if (selectedIds.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    const snapshot = tasks;
    const targetIds = [...selectedIds];
    setTasks((prev) =>
      prev.map((t) =>
        targetIds.includes(t.id) ? { ...t, status: nextStatus } : t
      )
    );
    try {
      const results = await Promise.all(
        targetIds.map(async (id) => {
          const res = await safeFetchJson<{ task?: Task }>(`/api/tasks/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: nextStatus }),
          });
          return res.ok ? res.data?.task ?? null : null;
        })
      );
      const failures = results.filter((r) => !r).length;
      if (failures > 0) {
        setTasks(snapshot);
        notify({
          tone: "error",
          title: "Bulk update incomplete",
          description: `${failures} task(s) could not be updated and changes were reverted.`,
        });
        return;
      }
      const updatedMap = new Map(
        results.filter((r): r is Task => Boolean(r)).map((t) => [t.id, t])
      );
      setTasks((prev) => prev.map((t) => updatedMap.get(t.id) ?? t));
      setSelectedIds([]);
      notify({
        tone: "success",
        title: `Updated ${targetIds.length} task(s) to ${formatLabel(nextStatus)}`,
      });
      router.refresh();
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleDrawerSave(event: FormEvent) {
    event.preventDefault();
    if (!activeTask || drawerSaving) return;
    setDrawerSaving(true);
    setDrawerError(null);
    try {
      const payload: Record<string, unknown> = {
        status: drawerStatus,
        priority: drawerPriority,
        blockerReason: drawerBlocker.trim() || null,
      };
      if (canCreateAndAssign) {
        payload.primaryAssigneeId = drawerAssigneeId || null;
      }
      const result = await safeFetchJson<{ task?: Task }>(
        `/api/tasks/${activeTask.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      if (!result.ok || !result.data?.task) {
        const msg = result.error ?? "Could not save task updates.";
        setDrawerError(msg);
        notify({ tone: "error", title: "Save failed", description: msg });
        return;
      }
      const updated = result.data.task;
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setActiveTask(updated);
      notify({ tone: "success", title: "Task saved" });
      router.refresh();
    } finally {
      setDrawerSaving(false);
    }
  }

  async function handleDrawerComment(event: FormEvent) {
    event.preventDefault();
    if (!activeTask || !commentBody.trim() || postingComment) return;
    setPostingComment(true);
    setDrawerError(null);
    try {
      const result = await safeFetchJson<{ comment?: TaskComment }>(
        `/api/tasks/${activeTask.id}/comments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ body: commentBody.trim() }),
        }
      );
      if (!result.ok || !result.data?.comment) {
        const msg = result.error ?? "Could not post comment.";
        setDrawerError(msg);
        notify({ tone: "error", title: "Comment failed", description: msg });
        return;
      }
      setDrawerComments((prev) => [...prev, result.data!.comment!]);
      setCommentBody("");
      notify({ tone: "success", title: "Comment added" });
      router.refresh();
    } finally {
      setPostingComment(false);
    }
  }

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / pageSize))
  );
  const pageItems = filtered.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="heading-4 text-white">Tasks</h1>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs<"list" | "board">
            value={viewMode}
            onChange={setViewMode}
            items={[
              { value: "list", label: "List", icon: <ListBullets size={14} /> },
              { value: "board", label: "Board", icon: <Columns size={14} /> },
            ]}
          />
          {canCreateAndAssign ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setError(null);
                setShowCreate(true);
              }}
            >
              <Plus size={16} />
              New Task
            </Button>
          ) : null}
        </div>
      </div>

      {error ? <InlineAlert tone="error" message={error} /> : null}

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
            placeholder="Search tasks, descriptions, or blockers..."
            className="pl-9"
          />
        </div>
        <div className="w-full sm:w-40">
          <Select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Statuses</option>
            {TASK_STATUSES.map((st) => (
              <option key={st} value={st}>
                {formatLabel(st)}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-full sm:w-36">
          <Select
            aria-label="Filter priority"
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All Priorities</option>
            {TASK_PRIORITIES.map((pr) => (
              <option key={pr} value={pr}>
                {formatLabel(pr)}
              </option>
            ))}
          </Select>
        </div>
        <Button
          variant={overdueOnly ? "danger" : "secondary"}
          size="sm"
          onClick={() => {
            setOverdueOnly((prev) => !prev);
            setPage(1);
          }}
        >
          <Warning size={15} />
          Overdue Only
        </Button>
      </Card>

      {/* Safe Bulk Action Bar */}
      {selectedIds.length > 0 ? (
        <SurfaceTile className="animate-aspread-scale flex flex-wrap items-center justify-between gap-3 border-blue-500/40 bg-blue-950/25">
          <span className="body-5 text-white tabular-nums">
            {selectedIds.length} task(s) selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="xsm"
              variant="secondary"
              disabled={bulkBusy}
              onClick={() => void handleBulkStatus("in_progress")}
            >
              Mark In Progress
            </Button>
            <Button
              size="xsm"
              variant="secondary"
              disabled={bulkBusy}
              onClick={() => void handleBulkStatus("in_review")}
            >
              Mark In Review
            </Button>
            <Button
              size="xsm"
              variant="accent"
              disabled={bulkBusy}
              onClick={() => void handleBulkStatus("done")}
            >
              Mark Done
            </Button>
            <Button
              size="xsm"
              variant="ghost"
              disabled={bulkBusy}
              onClick={() => setSelectedIds([])}
            >
              Clear
            </Button>
          </div>
        </SurfaceTile>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          icon={<CheckSquare size={20} />}
          title="No tasks match current filters"
          description="Create a task or ask Assistant to create and assign one."
          action={
            canCreateAndAssign ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setShowCreate(true)}
              >
                <Plus size={15} />
                Create Task
              </Button>
            ) : null
          }
        />
      ) : viewMode === "list" ? (
        <div className="space-y-3">
          {pageItems.map((task) => {
            const overdue = isOverdue(task.due_at, task.status);
            const checked = selectedIds.includes(task.id);
            return (
              <Card
                key={task.id}
                interactive
                className="flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <input
                    type="checkbox"
                    aria-label={`Select ${task.title}`}
                    checked={checked}
                    onChange={() => toggleSelected(task.id)}
                    className="mt-1 h-4 w-4 rounded border-[#404040] bg-[#181818] accent-blue-500 cursor-pointer"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openTaskDrawer(task)}
                        className="title-4 text-left text-white hover:text-blue-400 transition-colors duration-200 cursor-pointer"
                      >
                        {task.title}
                      </button>
                      <Badge tone={priorityTone(task.priority)}>
                        {formatLabel(task.priority)}
                      </Badge>
                      {overdue ? <Badge tone="red">Overdue</Badge> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 caption-5 text-neutral-400">
                      <span>
                        Assignee:{" "}
                        {task.primary_assignee_id
                          ? teamMap.get(task.primary_assignee_id) ?? "Assigned"
                          : "Unassigned"}
                      </span>
                      {task.project_id ? (
                        <span>
                          Project:{" "}
                          {projectMap.get(task.project_id) ?? "Linked Project"}
                        </span>
                      ) : null}
                      <span className="font-mono tabular-nums">
                        Due {formatISTDate(task.due_at)}
                      </span>
                    </div>
                    {task.blocker_reason ? (
                      <SurfaceTile className="mt-2 border-red-900/60 py-1.5">
                        <p className="caption-4 text-red-300">
                          Blocker: {task.blocker_reason}
                        </p>
                      </SurfaceTile>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={taskStatusTone(task.status)}>
                    {formatLabel(task.status)}
                  </Badge>
                  <div className="w-full sm:w-36">
                    <Select
                      aria-label={`Change status for ${task.title}`}
                      disabled={updatingTaskId === task.id}
                      value={task.status}
                      onChange={(e) =>
                        void quickStatusUpdate(
                          task.id,
                          e.target.value as TaskStatus
                        )
                      }
                    >
                      {TASK_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {formatLabel(st)}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <Link
                    href={`/tasks/${task.id}`}
                    aria-label={`Open full page for ${task.title}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#313131] bg-[#272727] text-neutral-300 hover:text-white"
                  >
                    <ArrowUpRight size={14} />
                  </Link>
                </div>
              </Card>
            );
          })}

          <PaginationControls
            page={safePage}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        </div>
      ) : (
        /* Kanban Board View */
        <div className="grid gap-3 overflow-x-auto pb-2 md:grid-cols-2 xl:grid-cols-5">
          {TASK_STATUSES.map((colStatus) => {
            const colTasks = filtered.filter((t) => t.status === colStatus);
            return (
              <div
                key={colStatus}
                className="flex min-w-[230px] flex-col gap-2.5 rounded-2xl border border-[#313131] bg-[#1F1F1F] p-3"
              >
                <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#313131]">
                  <Badge tone={taskStatusTone(colStatus)}>
                    {formatLabel(colStatus)}
                  </Badge>
                  <span className="font-mono text-xs tabular-nums text-neutral-400">
                    {colTasks.length}
                  </span>
                </div>

                <div className="space-y-2">
                  {colTasks.length === 0 ? (
                    <p className="caption-5 py-4 text-center text-neutral-500">
                      No tasks
                    </p>
                  ) : (
                    colTasks.map((task) => {
                      const overdue = isOverdue(task.due_at, task.status);
                      return (
                        <SurfaceTile
                          key={task.id}
                          interactive
                          className="space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => openTaskDrawer(task)}
                              className="body-5 text-left text-white hover:text-blue-400 cursor-pointer"
                            >
                              {task.title}
                            </button>
                            <Badge tone={priorityTone(task.priority)}>
                              {formatLabel(task.priority)}
                            </Badge>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-1 caption-5 text-neutral-400">
                            <span className="truncate">
                              {task.primary_assignee_id
                                ? teamMap.get(task.primary_assignee_id) ?? "Assigned"
                                : "Unassigned"}
                            </span>
                            <span
                              className={
                                overdue
                                  ? "font-mono text-red-400"
                                  : "font-mono"
                              }
                            >
                              {formatISTDate(task.due_at)}
                            </span>
                          </div>

                          <Select
                            aria-label={`Move ${task.title}`}
                            className="py-1 text-xs"
                            disabled={updatingTaskId === task.id}
                            value={task.status}
                            onChange={(e) =>
                              void quickStatusUpdate(
                                task.id,
                                e.target.value as TaskStatus
                              )
                            }
                          >
                            {TASK_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {formatLabel(st)}
                              </option>
                            ))}
                          </Select>
                        </SurfaceTile>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* New Task Slide-Over Drawer */}
      <SlideOverDrawer
        open={showCreate && canCreateAndAssign}
        onClose={() => setShowCreate(false)}
        title="New Task"
      >
        <form noValidate onSubmit={handleCreateTask} className="space-y-4">
          {error ? <InlineAlert tone="error" message={error} /> : null}
          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Task Title
            </label>
            <Input
              required
              aria-invalid={Boolean(titleError)}
              value={title}
              onChange={(e) => {
                setTitleError(null);
                setTitle(e.target.value);
              }}
              placeholder="Finish homepage hero section"
            />
            <FieldError message={titleError} />
          </div>

          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Project (Optional)
            </label>
            <Select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">No project linked</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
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
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Priority
              </label>
              <Select
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
              >
                {TASK_PRIORITIES.map((pr) => (
                  <option key={pr} value={pr}>
                    {formatLabel(pr)}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Deadline (Date or natural phrase)
            </label>
            <Input
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              placeholder="2026-12-20 or Friday"
            />
          </div>

          {team.length > 1 ? (
            <div>
              <p className="caption-4 mb-2 text-neutral-300">
                Additional Collaborators
              </p>
              <div className="flex flex-wrap gap-2">
                {team.map((m) => {
                  const checked = extraAssigneeIds.includes(m.userId);
                  return (
                    <button
                      key={m.userId}
                      type="button"
                      onClick={() => toggleExtraAssignee(m.userId)}
                      className={`caption-4 rounded-lg border px-2.5 py-1 transition-colors duration-200 cursor-pointer ${
                        checked
                          ? "border-blue-500 bg-blue-600/20 text-white"
                          : "border-[#313131] bg-[#272727] text-neutral-400"
                      }`}
                    >
                      {m.fullName}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Task Details
            </label>
            <Textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Acceptance criteria, links, or deliverables"
            />
          </div>

          <div className="flex items-center gap-2 pt-2">
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? "Saving..." : "Create Task"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowCreate(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      </SlideOverDrawer>

      {/* Slide-Over Task Detail & Comments Drawer */}
      <SlideOverDrawer
        open={Boolean(activeTask)}
        onClose={() => setActiveTask(null)}
        title={activeTask?.title ?? "Task Details"}
        subtitle={
          activeTask
            ? `Due ${formatISTDateTime(activeTask.due_at)}`
            : undefined
        }
      >
        {activeTask ? (
          <div className="space-y-5">
            {drawerError ? <InlineAlert tone="error" message={drawerError} /> : null}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={taskStatusTone(activeTask.status)}>
                  {formatLabel(activeTask.status)}
                </Badge>
                <Badge tone={priorityTone(activeTask.priority)}>
                  {formatLabel(activeTask.priority)}
                </Badge>
              </div>
              <Link
                href={`/tasks/${activeTask.id}`}
                className="caption-4 inline-flex items-center gap-1 text-blue-400 hover:underline"
              >
                Open Full Page
                <ArrowUpRight size={13} />
              </Link>
            </div>

            {activeTask.description ? (
              <SurfaceTile>
                <p className="caption-4 mb-1 text-neutral-400">Description</p>
                <p className="body-6 text-neutral-200">
                  {activeTask.description}
                </p>
              </SurfaceTile>
            ) : null}

            <form onSubmit={handleDrawerSave} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="caption-4 mb-1 block text-neutral-300">
                    Status
                  </label>
                  <Select
                    value={drawerStatus}
                    onChange={(e) =>
                      setDrawerStatus(e.target.value as TaskStatus)
                    }
                  >
                    {TASK_STATUSES.map((st) => (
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
                    value={drawerPriority}
                    onChange={(e) =>
                      setDrawerPriority(e.target.value as TaskPriority)
                    }
                  >
                    {TASK_PRIORITIES.map((pr) => (
                      <option key={pr} value={pr}>
                        {formatLabel(pr)}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {canCreateAndAssign ? (
                <div>
                  <label className="caption-4 mb-1 block text-neutral-300">
                    Primary Assignee
                  </label>
                  <Select
                    value={drawerAssigneeId}
                    onChange={(e) => setDrawerAssigneeId(e.target.value)}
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
                  Blocker Reason (Optional)
                </label>
                <Input
                  value={drawerBlocker}
                  onChange={(e) => setDrawerBlocker(e.target.value)}
                  placeholder="Clarify waiting dependencies if blocked"
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={drawerSaving}
              >
                {drawerSaving ? "Saving..." : "Save Task Updates"}
              </Button>
            </form>

            {drawerAssignees.length > 0 ? (
              <div className="space-y-1.5 border-t border-[#313131] pt-4">
                <p className="caption-4 text-neutral-400">Collaborators</p>
                <div className="flex flex-wrap gap-1.5">
                  {drawerAssignees.map((a) => (
                    <Badge key={a.id} tone="neutral">
                      {teamMap.get(a.user_id) ?? "Studio Member"}
                    </Badge>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="space-y-3 border-t border-[#313131] pt-4">
              <div className="flex items-center gap-2">
                <ChatCenteredText size={16} className="text-blue-400" />
                <p className="title-4 text-white">
                  Comments ({drawerComments.length})
                </p>
              </div>

              {drawerLoading ? (
                <div className="space-y-2">
                  <SkeletonBlock className="h-12 w-full" />
                  <SkeletonBlock className="h-12 w-4/5" />
                </div>
              ) : drawerComments.length === 0 ? (
                <p className="caption-4 text-neutral-500">
                  No comments yet. Post an update below.
                </p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {drawerComments.map((c) => (
                    <SurfaceTile key={c.id} className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="caption-3 text-white">
                          {teamMap.get(c.author_user_id) ?? "Member"}
                        </span>
                        <span className="caption-5 text-neutral-500">
                          {formatISTDateTime(c.created_at)}
                        </span>
                      </div>
                      <p className="body-6 text-neutral-300">{c.body}</p>
                    </SurfaceTile>
                  ))}
                </div>
              )}

              <form onSubmit={handleDrawerComment} className="flex gap-2">
                <Input
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Write a task update..."
                  disabled={postingComment}
                />
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={postingComment || !commentBody.trim()}
                >
                  <PaperPlaneRight size={14} />
                  Post
                </Button>
              </form>
            </div>
          </div>
        ) : null}
      </SlideOverDrawer>
    </div>
  );
}
