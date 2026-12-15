"use client";

import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Buildings,
  MagnifyingGlass,
  Plus,
} from "@phosphor-icons/react";
import { formatISTDate } from "@/lib/domain/dates";
import { formatLabel } from "@/lib/utils";
import type { ClientLead, LeadSource, LeadStatus } from "@/lib/domain/types";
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

const LEAD_STATUSES: LeadStatus[] = [
  "new",
  "contacted",
  "qualified",
  "proposal_pending",
  "won",
  "lost",
];

const LEAD_SOURCES: LeadSource[] = [
  "website",
  "telegram",
  "referral",
  "manual",
];

function leadStatusTone(status: LeadStatus) {
  if (status === "won") return "green";
  if (status === "lost") return "red";
  if (status === "proposal_pending" || status === "qualified") return "blue";
  if (status === "contacted") return "amber";
  return "neutral";
}

export function ClientsClient({
  initialLeads,
  team,
  canEdit,
}: {
  initialLeads: ClientLead[];
  team: TeamOption[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [leads, setLeads] = useState(initialLeads);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [showCreate, setShowCreate] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [source, setSource] = useState<LeadSource>("website");
  const [assignedUserId, setAssignedUserId] = useState(team[0]?.userId ?? "");
  const [nextFollowUpAt, setNextFollowUpAt] = useState("");
  const [requirements, setRequirements] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const teamMap = useMemo(
    () => new Map(team.map((m) => [m.userId, m.fullName])),
    [team]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((lead) => {
      if (statusFilter !== "all" && lead.status !== statusFilter) return false;
      if (q) {
        return (
          lead.company_name.toLowerCase().includes(q) ||
          lead.contact_name.toLowerCase().includes(q) ||
          lead.requirements.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [leads, search, statusFilter]);

  async function handleCreateLead(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName,
          contactName,
          contactEmail: contactEmail || null,
          contactPhone: contactPhone || null,
          source,
          assignedUserId: assignedUserId || null,
          nextFollowUpAt: nextFollowUpAt || null,
          requirements,
        }),
      });
      const data = (await res.json()) as { lead?: ClientLead; error?: string };
      if (!res.ok || !data.lead) {
        setError(data.error ?? "Failed to create client lead.");
        return;
      }
      setLeads((prev) => [data.lead!, ...prev]);
      setCompanyName("");
      setContactName("");
      setContactEmail("");
      setContactPhone("");
      setRequirements("");
      setNextFollowUpAt("");
      setShowCreate(false);
      setNotice(`Added lead for ${data.lead.company_name}.`);
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusChange(leadId: string, status: LeadStatus) {
    setError(null);
    const res = await fetch(`/api/clients/${leadId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const data = (await res.json()) as { lead?: ClientLead; error?: string };
    if (!res.ok || !data.lead) {
      setError(data.error ?? "Failed to update lead.");
      return;
    }
    setLeads((prev) => prev.map((l) => (l.id === leadId ? data.lead! : l)));
    router.refresh();
  }

  async function convertLeadToProject(lead: ClientLead) {
    setError(null);
    setNotice(null);
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `${lead.company_name} Delivery`,
        clientName: lead.company_name,
        description: lead.requirements,
        ownerUserId: lead.assigned_user_id,
        status: "active",
      }),
    });
    const data = (await res.json()) as { project?: { id: string; name: string }; error?: string };
    if (!res.ok || !data.project) {
      setError(data.error ?? "Could not convert lead into project.");
      return;
    }
    await handleStatusChange(lead.id, "won");
    setNotice(`Created project "${data.project.name}" from won lead.`);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="heading-4 text-white">Clients and Enquiries</h1>
          <p className="body-6 text-neutral-400">
            Track website enquiries, project requirements, follow up dates, and
            assigned owners.
          </p>
        </div>
        {canEdit ? (
          <Button
            variant="primary"
            size="sm"
            onClick={() => setShowCreate((prev) => !prev)}
          >
            <Plus size={16} />
            {showCreate ? "Close Form" : "New Enquiry"}
          </Button>
        ) : null}
      </div>

      {error ? <InlineAlert tone="error" message={error} /> : null}
      {notice ? <InlineAlert tone="success" message={notice} /> : null}

      {showCreate && canEdit ? (
        <Card className="space-y-4">
          <h2 className="title-3 text-white">Log Client Lead or Enquiry</h2>
          <form onSubmit={handleCreateLead} className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Company Name
              </label>
              <Input
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Apex Commerce Pvt Ltd"
              />
            </div>
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Contact Name
              </label>
              <Input
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Priya Nair"
              />
            </div>
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Contact Email
              </label>
              <Input
                type="email"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                placeholder="priya@apexcommerce.in"
              />
            </div>
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Contact Phone (E.164)
              </label>
              <Input
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+919876543210"
              />
            </div>
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Lead Source
              </label>
              <Select
                value={source}
                onChange={(e) => setSource(e.target.value as LeadSource)}
              >
                {LEAD_SOURCES.map((src) => (
                  <option key={src} value={src}>
                    {formatLabel(src)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Assigned To
                </label>
                <Select
                  value={assignedUserId}
                  onChange={(e) => setAssignedUserId(e.target.value)}
                >
                  {team.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.fullName}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Follow Up
                </label>
                <Input
                  type="date"
                  value={nextFollowUpAt}
                  onChange={(e) => setNextFollowUpAt(e.target.value)}
                />
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="caption-4 mb-1 block text-neutral-300">
                Project Requirements
              </label>
              <Textarea
                required
                rows={3}
                value={requirements}
                onChange={(e) => setRequirements(e.target.value)}
                placeholder="Web design, booking workflow, and CRM integration"
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" disabled={submitting}>
                {submitting ? "Saving..." : "Save Client Lead"}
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
            placeholder="Search company, contact, or requirements..."
            className="pl-9"
          />
        </div>
        <div className="w-48">
          <Select
            aria-label="Filter lead status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="all">All Statuses</option>
            {LEAD_STATUSES.map((st) => (
              <option key={st} value={st}>
                {formatLabel(st)}
              </option>
            ))}
          </Select>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Buildings size={20} />}
          title="No client enquiries yet"
          description="Log a client lead manually or connect SAI-07-Client-Enquiry from n8n to capture website enquiries automatically."
        />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {filtered
              .slice((page - 1) * pageSize, page * pageSize)
              .map((lead) => (
                <Card key={lead.id} className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="title-3 truncate text-white">
                        {lead.company_name}
                      </h2>
                      <p className="caption-4 text-neutral-400">
                        {lead.contact_name}
                        {lead.contact_email ? ` · ${lead.contact_email}` : ""}
                      </p>
                    </div>
                    <Badge tone={leadStatusTone(lead.status)}>
                      {formatLabel(lead.status)}
                    </Badge>
                  </div>

                  <p className="body-6 text-neutral-300">{lead.requirements}</p>

                  <SurfaceTile className="flex flex-wrap items-center justify-between gap-2">
                    <span className="caption-5 text-neutral-400">
                      Owner:{" "}
                      {lead.assigned_user_id
                        ? teamMap.get(lead.assigned_user_id) ?? "Assigned"
                        : "Unassigned"}{" "}
                      · Source: {formatLabel(lead.source)}
                    </span>
                    <span className="caption-5 text-neutral-400">
                      Follow up {formatISTDate(lead.next_follow_up_at)}
                    </span>
                  </SurfaceTile>

                  {canEdit ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <Select
                        aria-label={`Lead status for ${lead.company_name}`}
                        className="w-44"
                        value={lead.status}
                        onChange={(e) =>
                          void handleStatusChange(
                            lead.id,
                            e.target.value as LeadStatus
                          )
                        }
                      >
                        {LEAD_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {formatLabel(st)}
                          </option>
                        ))}
                      </Select>

                      {lead.status !== "won" ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void convertLeadToProject(lead)}
                        >
                          Convert to Project
                          <ArrowRight size={14} />
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </Card>
              ))}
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
