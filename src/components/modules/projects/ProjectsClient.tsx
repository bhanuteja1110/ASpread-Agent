"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FolderSimple,
  MagnifyingGlass,
  Plus,
  Warning,
} from "@phosphor-icons/react";
import { formatISTDate, isOverdue } from "@/lib/domain/dates";
import { formatLabel } from "@/lib/utils";
import type { Project, ProjectStatus } from "@/lib/domain/types";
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

const PROJECT_STATUSES: ProjectStatus[] = [
  "planning",
  "active",
  "on_hold",
  "completed",
  "cancelled",
];

function statusTone(status: ProjectStatus) {
  if (status === "active") return "blue";
  if (status === "completed") return "green";
  if (status === "on_hold") return "amber";
  if (status === "cancelled") return "red";
  return "neutral";
}

export function ProjectsClient({
  initialProjects,
  team,
  canEdit,
}: {
  initialProjects: Project[];
  team: TeamOption[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [projects, setProjects] = useState(initialProjects);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [clientName, setClientName] = useState("");
  const [description, setDescription] = useState("");
  const [ownerUserId, setOwnerUserId] = useState(team[0]?.userId ?? "");
  const [status, setStatus] = useState<ProjectStatus>("active");
  const [deadlineAt, setDeadlineAt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const teamMap = useMemo(
    () => new Map(team.map((m) => [m.userId, m.fullName])),
    [team]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((project) => {
      if (statusFilter !== "all" && project.status !== statusFilter) {
        return false;
      }
      if (overdueOnly && !isOverdue(project.deadline_at, project.status)) {
        return false;
      }
      if (q) {
        return (
          project.name.toLowerCase().includes(q) ||
          (project.client_name ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [projects, search, statusFilter, overdueOnly]);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          clientName: clientName || null,
          description: description || null,
          ownerUserId: ownerUserId || null,
          status,
          deadlineAt: deadlineAt || null,
        }),
      });
      const data = (await res.json()) as { project?: Project; error?: string };
      if (!res.ok || !data.project) {
        setError(data.error ?? "Failed to create project.");
        return;
      }
      setProjects((prev) => [data.project!, ...prev]);
      setName("");
      setClientName("");
      setDescription("");
      setDeadlineAt("");
      setShowCreate(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="heading-4 text-white">Projects</h1>
          <p className="body-6 text-neutral-400">
            Track client deliverables, project owners, milestones, and target
            deadlines in IST.
          </p>
        </div>
        {canEdit ? (
          <Button
            variant="primary"
            size="sm"
            onClick={() => setShowCreate((prev) => !prev)}
          >
            <Plus size={16} />
            {showCreate ? "Close Form" : "New Project"}
          </Button>
        ) : null}
      </div>

      {showCreate && canEdit ? (
        <Card className="space-y-4">
          <h2 className="title-3 text-white">Create Client Project</h2>
          {error ? <InlineAlert tone="error" message={error} /> : null}
          <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Project Name
              </label>
              <Input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Website Revamp 2026"
              />
            </div>
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Client Name
              </label>
              <Input
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Meridian Logistics"
              />
            </div>
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Project Owner
              </label>
              <Select
                value={ownerUserId}
                onChange={(e) => setOwnerUserId(e.target.value)}
              >
                {team.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.fullName}
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Status
                </label>
                <Select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                >
                  {PROJECT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {formatLabel(st)}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Deadline (YYYY/MM/DD)
                </label>
                <Input
                  type="date"
                  value={deadlineAt}
                  onChange={(e) => setDeadlineAt(e.target.value)}
                />
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="caption-4 mb-1 block text-neutral-300">
                Scope Summary
              </label>
              <Textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Key deliverables and success criteria"
              />
            </div>
            <div className="flex items-center gap-2 sm:col-span-2">
              <Button type="submit" variant="primary" disabled={submitting}>
                {submitting ? "Creating..." : "Create Project"}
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

      {/* Filter Bar */}
      <Card className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <MagnifyingGlass
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects or clients..."
            className="pl-9"
          />
        </div>
        <div className="w-44">
          <Select
            aria-label="Filter project status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            {PROJECT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {formatLabel(st)}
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
          icon={<FolderSimple size={20} />}
          title="No matching projects"
          description="Create a new studio project or adjust your search and status filters."
        />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {filtered
              .slice((page - 1) * pageSize, page * pageSize)
              .map((project) => {
                const overdue = isOverdue(project.deadline_at, project.status);
                return (
                  <Link
                    key={project.id}
                    href={`/projects/${project.id}`}
                    className="block"
                  >
                    <Card className="h-full space-y-3 transition-colors duration-300 hover:border-blue-500/40">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <h2 className="title-3 truncate text-white">
                            {project.name}
                          </h2>
                          <p className="caption-4 text-neutral-400">
                            {project.client_name || "Internal Studio Project"}
                          </p>
                        </div>
                        <Badge tone={statusTone(project.status)}>
                          {formatLabel(project.status)}
                        </Badge>
                      </div>

                      {project.description ? (
                        <p className="body-6 line-clamp-2 text-neutral-400">
                          {project.description}
                        </p>
                      ) : null}

                      <SurfaceTile className="flex flex-wrap items-center justify-between gap-2">
                        <span className="caption-4 text-neutral-300">
                          Owner:{" "}
                          {project.owner_user_id
                            ? teamMap.get(project.owner_user_id) ?? "Assigned"
                            : "Unassigned"}
                        </span>
                        <div className="flex items-center gap-2">
                          {overdue ? <Badge tone="red">Overdue</Badge> : null}
                          <span className="caption-5 text-neutral-400">
                            Due {formatISTDate(project.deadline_at)}
                          </span>
                        </div>
                      </SurfaceTile>
                    </Card>
                  </Link>
                );
              })}
          </div>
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
