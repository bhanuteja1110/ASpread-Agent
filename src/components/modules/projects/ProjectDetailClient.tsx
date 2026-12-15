"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle, Flag, Plus } from "@phosphor-icons/react";
import { formatISTDate } from "@/lib/domain/dates";
import { safeFetchJson } from "@/lib/http/client";
import { formatLabel } from "@/lib/utils";
import type {
  MilestoneStatus,
  Project,
  ProjectMilestone,
  ProjectStatus,
  Task,
} from "@/lib/domain/types";
import {
  Badge,
  Button,
  Card,
  FieldError,
  InlineAlert,
  Input,
  Select,
  SurfaceTile,
} from "@/components/ui/primitives";
import { useToast } from "@/components/ui/overlays";

const STATUSES: ProjectStatus[] = [
  "planning",
  "active",
  "on_hold",
  "completed",
  "cancelled",
];

export function ProjectDetailClient({
  initialProject,
  initialMilestones,
  tasks,
  canEdit,
}: {
  initialProject: Project;
  initialMilestones: ProjectMilestone[];
  tasks: Task[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [project, setProject] = useState(initialProject);
  const [milestones, setMilestones] = useState(initialMilestones);
  const [milestoneTitle, setMilestoneTitle] = useState("");
  const [milestoneDue, setMilestoneDue] = useState("");
  const [milestoneError, setMilestoneError] = useState<string | null>(null);
  const [savingStatus, setSavingStatus] = useState(false);
  const [addingMilestone, setAddingMilestone] = useState(false);
  const [updatingMilestoneId, setUpdatingMilestoneId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleStatusChange(nextStatus: ProjectStatus) {
    if (savingStatus) return;
    setError(null);
    setSavingStatus(true);
    try {
      const result = await safeFetchJson<{ project?: Project }>(
        `/api/projects/${project.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      if (!result.ok || !result.data?.project) {
        setError(result.error ?? "Failed to update project status.");
        return;
      }
      setProject(result.data.project);
      notify({ tone: "success", title: `Project moved to ${formatLabel(nextStatus)}` });
      router.refresh();
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleAddMilestone(event: FormEvent) {
    event.preventDefault();
    if (addingMilestone) return;
    setError(null);
    setMilestoneError(null);

    if (milestoneTitle.trim().length < 2) {
      setMilestoneError("Enter a milestone title.");
      return;
    }

    setAddingMilestone(true);
    try {
      const result = await safeFetchJson<{ milestone?: ProjectMilestone }>(
        `/api/projects/${project.id}/milestones`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: milestoneTitle.trim(),
            dueAt: milestoneDue || null,
            sortOrder: milestones.length,
          }),
        }
      );
      if (!result.ok || !result.data?.milestone) {
        setError(result.error ?? "Failed to create milestone.");
        return;
      }
      setMilestones((prev) => [...prev, result.data!.milestone!]);
      setMilestoneTitle("");
      setMilestoneDue("");
      notify({ tone: "success", title: "Milestone added" });
      router.refresh();
    } finally {
      setAddingMilestone(false);
    }
  }

  async function handleMilestoneStatus(
    milestoneId: string,
    status: MilestoneStatus
  ) {
    if (updatingMilestoneId === milestoneId) return;
    setError(null);
    setUpdatingMilestoneId(milestoneId);
    try {
      const result = await safeFetchJson<{ milestone?: ProjectMilestone }>(
        `/api/projects/${project.id}/milestones`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ milestoneId, status }),
        }
      );
      if (!result.ok || !result.data?.milestone) {
        setError(result.error ?? "Failed to update milestone.");
        return;
      }
      const updated = result.data.milestone;
      setMilestones((prev) =>
        prev.map((m) => (m.id === milestoneId ? updated : m))
      );
      notify({ tone: "success", title: "Milestone updated" });
      router.refresh();
    } finally {
      setUpdatingMilestoneId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/projects"
            className="caption-4 inline-flex items-center gap-1.5 text-neutral-400 hover:text-white"
          >
            <ArrowLeft size={14} />
            Back to Projects
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="heading-4 text-white">{project.name}</h1>
            <Badge tone="blue">{formatLabel(project.status)}</Badge>
          </div>
          <p className="body-6 text-neutral-400">
            Client: {project.client_name || "Internal"} · Deadline{" "}
            {formatISTDate(project.deadline_at)}
          </p>
        </div>

        {canEdit ? (
          <div className="w-48">
            <Select
              aria-label="Update project status"
              disabled={savingStatus}
              value={project.status}
              onChange={(e) =>
                handleStatusChange(e.target.value as ProjectStatus)
              }
            >
              {STATUSES.map((st) => (
                <option key={st} value={st}>
                  {formatLabel(st)}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
      </div>

      {error ? <InlineAlert tone="error" message={error} /> : null}

      {project.description ? (
        <Card>
          <h2 className="title-4 mb-1 text-white">Project Scope</h2>
          <p className="body-6 text-neutral-300">{project.description}</p>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <Flag size={18} className="text-blue-400" />
            <h2 className="title-3 text-white">Milestones</h2>
          </div>

          {canEdit ? (
            <form noValidate onSubmit={handleAddMilestone} className="space-y-1.5">
              <div className="flex flex-wrap gap-2">
                <Input
                  required
                  aria-invalid={Boolean(milestoneError)}
                  className="flex-1 min-w-[160px]"
                  value={milestoneTitle}
                  onChange={(e) => {
                    setMilestoneError(null);
                    setMilestoneTitle(e.target.value);
                  }}
                  placeholder="Add milestone..."
                />
                <Input
                  type="date"
                  className="w-full sm:w-40"
                  value={milestoneDue}
                  onChange={(e) => setMilestoneDue(e.target.value)}
                />
                <Button type="submit" size="sm" disabled={addingMilestone}>
                  <Plus size={14} />
                  {addingMilestone ? "Adding..." : "Add"}
                </Button>
              </div>
              <FieldError message={milestoneError} />
            </form>
          ) : null}

          <div className="space-y-2">
            {milestones.length === 0 ? (
              <p className="body-6 text-neutral-400">
                No milestones added for this project yet.
              </p>
            ) : (
              milestones.map((ms) => (
                <SurfaceTile
                  key={ms.id}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="body-5 text-white">{ms.title}</p>
                    <p className="caption-5 text-neutral-400">
                      Due {formatISTDate(ms.due_at)}
                    </p>
                  </div>
                  {canEdit ? (
                    <Select
                      aria-label={`Milestone status for ${ms.title}`}
                      className="w-36"
                      disabled={updatingMilestoneId === ms.id}
                      value={ms.status}
                      onChange={(e) =>
                        handleMilestoneStatus(
                          ms.id,
                          e.target.value as MilestoneStatus
                        )
                      }
                    >
                      <option value="pending">Pending</option>
                      <option value="in_progress">In Progress</option>
                      <option value="completed">Completed</option>
                    </Select>
                  ) : (
                    <Badge tone={ms.status === "completed" ? "green" : "neutral"}>
                      {formatLabel(ms.status)}
                    </Badge>
                  )}
                </SurfaceTile>
              ))
            )}
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle size={18} className="text-emerald-400" />
              <h2 className="title-3 text-white">Linked Tasks ({tasks.length})</h2>
            </div>
            <Link href="/tasks" className="caption-4 text-blue-400 hover:underline">
              Open Tasks
            </Link>
          </div>
          <div className="space-y-2">
            {tasks.length === 0 ? (
              <p className="body-6 text-neutral-400">
                No tasks linked to this project yet.
              </p>
            ) : (
              tasks.map((task) => (
                <Link key={task.id} href={`/tasks/${task.id}`} className="block">
                  <SurfaceTile className="flex items-center justify-between gap-3 hover:border-blue-500/40">
                    <div className="min-w-0">
                      <p className="body-5 truncate text-white">{task.title}</p>
                      <p className="caption-5 text-neutral-400">
                        Due {formatISTDate(task.due_at)}
                      </p>
                    </div>
                    <Badge
                      tone={
                        task.status === "done"
                          ? "green"
                          : task.status === "blocked"
                            ? "red"
                            : "blue"
                      }
                    >
                      {formatLabel(task.status)}
                    </Badge>
                  </SurfaceTile>
                </Link>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
