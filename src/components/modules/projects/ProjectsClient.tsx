"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  FolderSimple,
  ListBullets,
  MagnifyingGlass,
  Plus,
  SquaresFour,
  Warning,
} from "@phosphor-icons/react";
import { formatISTDate, isOverdue } from "@/lib/domain/dates";
import { safeFetchJson } from "@/lib/http/client";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { formatLabel } from "@/lib/utils";
import type { Project, ProjectStatus } from "@/lib/domain/types";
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
  SurfaceTile,
  Textarea,
} from "@/components/ui/primitives";
import { SlideOverDrawer, useToast } from "@/components/ui/overlays";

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
  const { notify } = useToast();
  const [projects, setProjects] = useState(initialProjects);
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards");
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 160);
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
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const teamMap = useMemo(
    () => new Map(team.map((m) => [m.userId, m.fullName])),
    [team]
  );

  const countsByStatus = useMemo(() => {
    const counts: Record<string, number> = { all: projects.length };
    for (const s of PROJECT_STATUSES) counts[s] = 0;
    for (const p of projects) {
      counts[p.status] = (counts[p.status] ?? 0) + 1;
    }
    return counts;
  }, [projects]);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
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
          (project.client_name ?? "").toLowerCase().includes(q) ||
          (project.description ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [projects, debouncedSearch, statusFilter, overdueOnly]);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setNameError(null);

    if (name.trim().length < 2) {
      setNameError("Enter a project name with at least 2 characters.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await safeFetchJson<{ project?: Project }>("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          clientName: clientName.trim() || null,
          description: description.trim() || null,
          ownerUserId: ownerUserId || null,
          status,
          deadlineAt: deadlineAt || null,
        }),
      });
      if (!result.ok || !result.data?.project) {
        if (result.fieldErrors.name) setNameError(result.fieldErrors.name);
        setError(result.error ?? "Failed to create project.");
        return;
      }
      const created = result.data.project;
      setProjects((prev) => [created, ...prev]);
      setName("");
      setClientName("");
      setDescription("");
      setDeadlineAt("");
      setShowCreate(false);
      notify({
        tone: "success",
        title: "Project created",
        description: created.name,
      });
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function quickStatusChange(projectId: string, nextStatus: ProjectStatus) {
    if (updatingId === projectId) return;
    const prevSnapshot = projects;
    setUpdatingId(projectId);
    setProjects((prev) =>
      prev.map((p) => (p.id === projectId ? { ...p, status: nextStatus } : p))
    );
    try {
      const result = await safeFetchJson<{ project?: Project }>(
        `/api/projects/${projectId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      if (!result.ok || !result.data?.project) {
        setProjects(prevSnapshot);
        notify({
          tone: "error",
          title: "Project update failed",
          description: result.error ?? "Could not change project status.",
        });
        return;
      }
      const updated = result.data.project;
      setProjects((prev) =>
        prev.map((p) => (p.id === projectId ? updated : p))
      );
      notify({
        tone: "success",
        title: `Moved to ${formatLabel(nextStatus)}`,
      });
      router.refresh();
    } finally {
      setUpdatingId(null);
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
        <h1 className="heading-4 text-white">Projects</h1>

        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs<"cards" | "table">
            value={viewMode}
            onChange={setViewMode}
            items={[
              {
                value: "cards",
                label: "Cards",
                icon: <SquaresFour size={14} />,
              },
              {
                value: "table",
                label: "Table",
                icon: <ListBullets size={14} />,
              },
            ]}
          />
          {canEdit ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setError(null);
                setShowCreate(true);
              }}
            >
              <Plus size={16} />
              New Project
            </Button>
          ) : null}
        </div>
      </div>

      {/* Filter & Status Bar */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SegmentedTabs<string>
            value={statusFilter}
            onChange={(next) => {
              setStatusFilter(next);
              setPage(1);
            }}
            items={[
              { value: "all", label: "All", count: countsByStatus.all },
              {
                value: "active",
                label: "Active",
                count: countsByStatus.active,
              },
              {
                value: "planning",
                label: "Planning",
                count: countsByStatus.planning,
              },
              {
                value: "on_hold",
                label: "On Hold",
                count: countsByStatus.on_hold,
              },
              {
                value: "completed",
                label: "Completed",
                count: countsByStatus.completed,
              },
            ]}
          />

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
        </div>

        <Card className="p-3">
          <div className="relative">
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
              placeholder="Search projects, clients, or deliverables..."
              className="pl-9"
            />
          </div>
        </Card>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<FolderSimple size={20} />}
          title="No matching projects"
          description="Create a new studio project or adjust your search and status filters."
          action={
            canEdit ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setShowCreate(true)}
              >
                <Plus size={15} />
                Create Project
              </Button>
            ) : null
          }
        />
      ) : viewMode === "cards" ? (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {pageItems.map((project) => {
              const overdue = isOverdue(project.deadline_at, project.status);
              return (
                <Card
                  key={project.id}
                  interactive
                  className="flex h-full flex-col justify-between gap-3"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <Link
                          href={`/projects/${project.id}`}
                          className="title-3 inline-flex items-center gap-1.5 text-white hover:text-blue-400 transition-colors duration-200"
                        >
                          <span className="truncate">{project.name}</span>
                          <ArrowUpRight size={14} className="shrink-0" />
                        </Link>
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
                  </div>

                  <SurfaceTile className="flex flex-wrap items-center justify-between gap-2">
                    <span className="caption-4 text-neutral-300">
                      Owner:{" "}
                      {project.owner_user_id
                        ? teamMap.get(project.owner_user_id) ?? "Assigned"
                        : "Unassigned"}
                    </span>
                    <div className="flex items-center gap-2">
                      {overdue ? <Badge tone="red">Overdue</Badge> : null}
                      <span className="caption-5 font-mono tabular-nums text-neutral-400">
                        Due {formatISTDate(project.deadline_at)}
                      </span>
                    </div>
                  </SurfaceTile>
                </Card>
              );
            })}
          </div>

          <PaginationControls
            page={safePage}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        </div>
      ) : (
        <div className="space-y-4">
          <Card className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#313131] bg-[#181818] caption-3 text-neutral-400">
                    <th className="px-4 py-3">Project</th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Owner</th>
                    <th className="px-4 py-3">Deadline</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#313131]">
                  {pageItems.map((project) => {
                    const overdue = isOverdue(
                      project.deadline_at,
                      project.status
                    );
                    return (
                      <tr
                        key={project.id}
                        className="transition-colors duration-200 hover:bg-[#272727]/60"
                      >
                        <td className="px-4 py-3">
                          <Link
                            href={`/projects/${project.id}`}
                            className="body-4 text-white hover:text-blue-400"
                          >
                            {project.name}
                          </Link>
                        </td>
                        <td className="px-4 py-3 body-6 text-neutral-300">
                          {project.client_name || "Internal"}
                        </td>
                        <td className="px-4 py-3 body-6 text-neutral-300">
                          {project.owner_user_id
                            ? teamMap.get(project.owner_user_id) ?? "Assigned"
                            : "Unassigned"}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span className="caption-4 font-mono tabular-nums text-neutral-300">
                              {formatISTDate(project.deadline_at)}
                            </span>
                            {overdue ? <Badge tone="red">Overdue</Badge> : null}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {canEdit ? (
                            <Select
                              aria-label={`Status for ${project.name}`}
                              className="w-36 py-1 text-xs"
                              disabled={updatingId === project.id}
                              value={project.status}
                              onChange={(e) =>
                                void quickStatusChange(
                                  project.id,
                                  e.target.value as ProjectStatus
                                )
                              }
                            >
                              {PROJECT_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {formatLabel(st)}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <Badge tone={statusTone(project.status)}>
                              {formatLabel(project.status)}
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            href={`/projects/${project.id}`}
                            className="caption-4 inline-flex items-center gap-1 text-blue-400 hover:underline"
                          >
                            Open
                            <ArrowUpRight size={13} />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <PaginationControls
            page={safePage}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Slide Over New Project Drawer */}
      <SlideOverDrawer
        open={showCreate && canEdit}
        onClose={() => setShowCreate(false)}
        title="New Project"
      >
        <form noValidate onSubmit={handleCreate} className="space-y-4">
          {error ? <InlineAlert tone="error" message={error} /> : null}
          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Project Name
            </label>
            <Input
              required
              aria-invalid={Boolean(nameError)}
              value={name}
              onChange={(e) => {
                setNameError(null);
                setName(e.target.value);
              }}
              placeholder="Website Revamp"
            />
            <FieldError message={nameError} />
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
                Target Deadline
              </label>
              <Input
                type="date"
                value={deadlineAt}
                onChange={(e) => setDeadlineAt(e.target.value)}
              />
            </div>
          </div>
          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Scope Summary
            </label>
            <Textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Key deliverables and success criteria"
            />
          </div>
          <div className="flex items-center gap-2 pt-2">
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
      </SlideOverDrawer>
    </div>
  );
}
