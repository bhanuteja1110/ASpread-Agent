"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckSquare,
  MagnifyingGlass,
  Plus,
  Warning,
} from "@phosphor-icons/react";
import { formatISTDate, isOverdue } from "@/lib/domain/dates";
import { formatLabel } from "@/lib/utils";
import type {
  Project,
  Task,
  TaskPriority,
  TaskStatus,
} from "@/lib/domain/types";
import type { TeamOption } from "@/lib/db/team-lookup";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  InlineAlert,
  Input,
  PaginationControls,
  Select,
  SurfaceTile,
  Textarea,
} from "@/components/ui/primitives";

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
  const [tasks, setTasks] = useState(initialTasks);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 12;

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
  const [error, setError] = useState<string | null>(null);

  const teamMap = useMemo(
    () => new Map(team.map((m) => [m.userId, m.fullName])),
    [team]
  );
  const projectMap = useMemo(
    () => new Map(projects.map((p) => [p.id, p.name])),
    [projects]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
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
  }, [tasks, search, statusFilter, priorityFilter, overdueOnly]);

  function toggleExtraAssignee(userId: string) {
    setExtraAssigneeIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId]
    );
  }

  async function handleCreateTask(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description: description || null,
          projectId: projectId || null,
          primaryAssigneeId: primaryAssigneeId || null,
          assigneeIds: extraAssigneeIds,
          priority,
          dueAt: dueAt || null,
        }),
      });
      const data = (await res.json()) as { task?: Task; error?: string };
      if (!res.ok || !data.task) {
        setError(data.error ?? "Failed to create task.");
        return;
      }
      setTasks((prev) => [data.task!, ...prev]);
      setTitle("");
      setDescription("");
      setExtraAssigneeIds([]);
      setDueAt("");
      setShowCreate(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSubmitting(false);
    }
  }

  async function quickStatusUpdate(taskId: string, nextStatus: TaskStatus) {
    setError(null);
    const res = await fetch(`/api/tasks/${taskId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = (await res.json()) as { task?: Task; error?: string };
    if (!res.ok || !data.task) {
      setError(data.error ?? "Could not update task status.");
      return;
    }
    setTasks((prev) => prev.map((t) => (t.id === taskId ? data.task! : t)));
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="heading-4 text-white">Tasks</h1>
          <p className="body-6 text-neutral-400">
            Assign deliverables, monitor blockers, and track deadlines in IST.
          </p>
        </div>
        {canCreateAndAssign ? (
          <Button
            variant="primary"
            size="sm"
            onClick={() => setShowCreate((prev) => !prev)}
          >
            <Plus size={16} />
            {showCreate ? "Close Form" : "New Task"}
          </Button>
        ) : null}
      </div>

      {error ? <InlineAlert tone="error" message={error} /> : null}

      {showCreate && canCreateAndAssign ? (
        <Card className="space-y-4">
          <h2 className="title-3 text-white">Create Operational Task</h2>
          <form onSubmit={handleCreateTask} className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="caption-4 mb-1 block text-neutral-300">
                Task Title
              </label>
              <Input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Finish homepage hero section and QA"
              />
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
              <div className="sm:col-span-2">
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
                        className={`caption-4 rounded-lg border px-2.5 py-1 transition-colors duration-300 ${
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

            <div className="sm:col-span-2">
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

            <div className="flex items-center gap-2 sm:col-span-2">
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
        </Card>
      ) : null}

      <Card className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[200px] flex-1">
          <MagnifyingGlass
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks or blockers..."
            className="pl-9"
          />
        </div>
        <div className="w-40">
          <Select
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            {TASK_STATUSES.map((st) => (
              <option key={st} value={st}>
                {formatLabel(st)}
              </option>
            ))}
          </Select>
        </div>
        <div className="w-36">
          <Select
            aria-label="Filter priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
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
          onClick={() => setOverdueOnly((prev) => !prev)}
        >
          <Warning size={15} />
          Overdue Only
        </Button>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<CheckSquare size={20} />}
          title="No tasks match current filters"
          description="Create a task or ask ASpread AI Assistant to create and assign tasks using natural language."
        />
      ) : (
        <div className="space-y-3">
          {filtered
            .slice((page - 1) * pageSize, page * pageSize)
            .map((task) => {
              const overdue = isOverdue(task.due_at, task.status);
              return (
                <Card
                  key={task.id}
                  className="flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/tasks/${task.id}`}
                        className="title-4 text-white hover:text-blue-400 transition-colors duration-300"
                      >
                        {task.title}
                      </Link>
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
                      <span>Due {formatISTDate(task.due_at)}</span>
                    </div>
                    {task.blocker_reason ? (
                      <SurfaceTile className="mt-2 border-red-900/60 py-1.5">
                        <p className="caption-4 text-red-300">
                          Blocker: {task.blocker_reason}
                        </p>
                      </SurfaceTile>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2">
                    <Badge tone={taskStatusTone(task.status)}>
                      {formatLabel(task.status)}
                    </Badge>
                    <div className="w-36">
                      <Select
                        aria-label={`Change status for ${task.title}`}
                        value={task.status}
                        onChange={(e) =>
                          quickStatusUpdate(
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
                  </div>
                </Card>
              );
            })}
          <PaginationControls
            page={Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)))}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        </div>
      )}
    </div>
  );
}
