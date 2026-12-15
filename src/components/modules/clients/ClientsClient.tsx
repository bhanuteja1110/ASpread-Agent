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
import {
  safeFetchJson,
  validateEmail,
  validateOptionalPhone,
} from "@/lib/http/client";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { formatLabel } from "@/lib/utils";
import type { ClientLead, LeadSource, LeadStatus } from "@/lib/domain/types";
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
  const { notify } = useToast();
  const [leads, setLeads] = useState(initialLeads);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 160);
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [showCreate, setShowCreate] = useState(false);
  const [selectedLead, setSelectedLead] = useState<ClientLead | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [source, setSource] = useState<LeadSource>("website");
  const [assignedUserId, setAssignedUserId] = useState(team[0]?.userId ?? "");
  const [nextFollowUpAt, setNextFollowUpAt] = useState("");
  const [requirements, setRequirements] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [updatingLeadId, setUpdatingLeadId] = useState<string | null>(null);
  const [convertingLeadId, setConvertingLeadId] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const teamMap = useMemo(
    () => new Map(team.map((m) => [m.userId, m.fullName])),
    [team]
  );

  const countsByStatus = useMemo(() => {
    const counts: Record<string, number> = { all: leads.length };
    for (const s of LEAD_STATUSES) counts[s] = 0;
    for (const l of leads) {
      counts[l.status] = (counts[l.status] ?? 0) + 1;
    }
    return counts;
  }, [leads]);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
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
  }, [leads, debouncedSearch, statusFilter]);

  async function handleCreateLead(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setNotice(null);

    const nextErrs: Record<string, string> = {};
    if (companyName.trim().length < 2) {
      nextErrs.companyName = "Enter a company name.";
    }
    if (contactName.trim().length < 2) {
      nextErrs.contactName = "Enter a contact name.";
    }
    if (contactEmail.trim()) {
      const emailErr = validateEmail(contactEmail);
      if (emailErr) nextErrs.contactEmail = emailErr;
    }
    const phoneErr = validateOptionalPhone(contactPhone);
    if (phoneErr) nextErrs.contactPhone = phoneErr;
    if (requirements.trim().length < 4) {
      nextErrs.requirements = "Describe the project requirements briefly.";
    }
    if (Object.keys(nextErrs).length > 0) {
      setFieldErrors(nextErrs);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const result = await safeFetchJson<{ lead?: ClientLead }>("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: companyName.trim(),
          contactName: contactName.trim(),
          contactEmail: contactEmail.trim() || null,
          contactPhone: contactPhone.trim() || null,
          source,
          assignedUserId: assignedUserId || null,
          nextFollowUpAt: nextFollowUpAt || null,
          requirements: requirements.trim(),
        }),
      });
      if (!result.ok || !result.data?.lead) {
        if (Object.keys(result.fieldErrors).length > 0) {
          setFieldErrors(result.fieldErrors);
        }
        setError(result.error ?? "Failed to save enquiry.");
        return;
      }
      const created = result.data.lead;
      setLeads((prev) => [created, ...prev]);
      setCompanyName("");
      setContactName("");
      setContactEmail("");
      setContactPhone("");
      setRequirements("");
      setNextFollowUpAt("");
      setShowCreate(false);
      setNotice(`Added lead for ${created.company_name}.`);
      notify({
        tone: "success",
        title: "Enquiry saved",
        description: created.company_name,
      });
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusChange(leadId: string, status: LeadStatus) {
    if (updatingLeadId === leadId) return;
    setError(null);
    setUpdatingLeadId(leadId);
    const snapshot = leads;
    setLeads((prev) =>
      prev.map((l) => (l.id === leadId ? { ...l, status } : l))
    );
    try {
      const result = await safeFetchJson<{ lead?: ClientLead }>(
        `/api/clients/${leadId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        }
      );
      if (!result.ok || !result.data?.lead) {
        setLeads(snapshot);
        const msg = result.error ?? "Failed to update lead.";
        setError(msg);
        notify({ tone: "error", title: "Lead update failed", description: msg });
        return;
      }
      const updated = result.data.lead;
      setLeads((prev) => prev.map((l) => (l.id === leadId ? updated : l)));
      if (selectedLead?.id === leadId) setSelectedLead(updated);
      notify({ tone: "success", title: `Lead updated to ${formatLabel(status)}` });
      router.refresh();
    } finally {
      setUpdatingLeadId(null);
    }
  }

  async function convertLeadToProject(lead: ClientLead) {
    if (convertingLeadId === lead.id) return;
    setError(null);
    setNotice(null);
    setConvertingLeadId(lead.id);
    try {
      const result = await safeFetchJson<{
        project?: { id: string; name: string };
      }>("/api/projects", {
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
      if (!result.ok || !result.data?.project) {
        const msg = result.error ?? "Could not convert lead into project.";
        setError(msg);
        notify({ tone: "error", title: "Conversion failed", description: msg });
        return;
      }
      await handleStatusChange(lead.id, "won");
      const msg = `Created project "${result.data.project.name}" from won lead.`;
      setNotice(msg);
      notify({
        tone: "success",
        title: "Lead converted to project",
        description: result.data.project.name,
      });
    } finally {
      setConvertingLeadId(null);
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
        <h1 className="heading-4 text-white">Clients</h1>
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
            New Enquiry
          </Button>
        ) : null}
      </div>

      {error ? <InlineAlert tone="error" message={error} /> : null}
      {notice ? <InlineAlert tone="success" message={notice} /> : null}

      <div className="space-y-3">
        <SegmentedTabs<string>
          value={statusFilter}
          onChange={(next) => {
            setStatusFilter(next);
            setPage(1);
          }}
          items={[
            { value: "all", label: "All", count: countsByStatus.all },
            { value: "new", label: "New", count: countsByStatus.new },
            {
              value: "contacted",
              label: "Contacted",
              count: countsByStatus.contacted,
            },
            {
              value: "qualified",
              label: "Qualified",
              count: countsByStatus.qualified,
            },
            {
              value: "proposal_pending",
              label: "Proposal",
              count: countsByStatus.proposal_pending,
            },
            { value: "won", label: "Won", count: countsByStatus.won },
          ]}
        />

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
              placeholder="Search company, contact, or project requirements..."
              className="pl-9"
            />
          </div>
        </Card>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Buildings size={20} />}
          title="No matching enquiries"
          description="Add a client enquiry to track requirements and follow ups."
        />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            {pageItems.map((lead) => (
              <Card
                key={lead.id}
                interactive
                className="flex flex-col justify-between gap-3"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => setSelectedLead(lead)}
                        className="title-3 truncate text-left text-white hover:text-blue-400 transition-colors duration-200 cursor-pointer"
                      >
                        {lead.company_name}
                      </button>
                      <p className="caption-4 text-neutral-400">
                        {lead.contact_name}
                        {lead.contact_email ? ` · ${lead.contact_email}` : ""}
                      </p>
                    </div>
                    <Badge tone={leadStatusTone(lead.status)}>
                      {formatLabel(lead.status)}
                    </Badge>
                  </div>

                  <p className="body-6 line-clamp-3 text-neutral-300">
                    {lead.requirements}
                  </p>
                </div>

                <div className="space-y-3">
                  <SurfaceTile className="flex flex-wrap items-center justify-between gap-2">
                    <span className="caption-5 text-neutral-400">
                      Owner:{" "}
                      {lead.assigned_user_id
                        ? teamMap.get(lead.assigned_user_id) ?? "Assigned"
                        : "Unassigned"}{" "}
                      · Source: {formatLabel(lead.source)}
                    </span>
                    <span className="caption-5 font-mono tabular-nums text-neutral-400">
                      Follow up {formatISTDate(lead.next_follow_up_at)}
                    </span>
                  </SurfaceTile>

                  {canEdit ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <Select
                        aria-label={`Lead status for ${lead.company_name}`}
                        className="w-full sm:w-44"
                        disabled={updatingLeadId === lead.id}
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

                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setSelectedLead(lead)}
                        >
                          Inspect
                        </Button>
                        {lead.status !== "won" ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={convertingLeadId === lead.id}
                            onClick={() => void convertLeadToProject(lead)}
                          >
                            {convertingLeadId === lead.id
                              ? "Converting..."
                              : "Convert to Project"}
                            <ArrowRight size={14} />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>

          <PaginationControls
            page={safePage}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* New Client Enquiry Drawer */}
      <SlideOverDrawer
        open={showCreate && canEdit}
        onClose={() => setShowCreate(false)}
        title="New Client Enquiry"
      >
        <form noValidate onSubmit={handleCreateLead} className="space-y-4">
          {error ? <InlineAlert tone="error" message={error} /> : null}
          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Company Name
            </label>
            <Input
              required
              aria-invalid={Boolean(fieldErrors.companyName)}
              value={companyName}
              onChange={(e) => {
                setFieldErrors((prev) => ({ ...prev, companyName: "" }));
                setCompanyName(e.target.value);
              }}
              placeholder="Apex Commerce Pvt Ltd"
            />
            <FieldError message={fieldErrors.companyName} />
          </div>
          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Contact Name
            </label>
            <Input
              required
              aria-invalid={Boolean(fieldErrors.contactName)}
              value={contactName}
              onChange={(e) => {
                setFieldErrors((prev) => ({ ...prev, contactName: "" }));
                setContactName(e.target.value);
              }}
              placeholder="Priya Nair"
            />
            <FieldError message={fieldErrors.contactName} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Contact Email
              </label>
              <Input
                type="email"
                aria-invalid={Boolean(fieldErrors.contactEmail)}
                value={contactEmail}
                onChange={(e) => {
                  setFieldErrors((prev) => ({ ...prev, contactEmail: "" }));
                  setContactEmail(e.target.value);
                }}
                placeholder="priya@apexcommerce.in"
              />
              <FieldError message={fieldErrors.contactEmail} />
            </div>
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Phone Number (Optional)
              </label>
              <Input
                aria-invalid={Boolean(fieldErrors.contactPhone)}
                value={contactPhone}
                onChange={(e) => {
                  setFieldErrors((prev) => ({ ...prev, contactPhone: "" }));
                  setContactPhone(e.target.value);
                }}
                placeholder="+919876543210"
              />
              <FieldError message={fieldErrors.contactPhone} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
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
          </div>
          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Follow Up Date
            </label>
            <Input
              type="date"
              value={nextFollowUpAt}
              onChange={(e) => setNextFollowUpAt(e.target.value)}
            />
          </div>
          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Project Requirements
            </label>
            <Textarea
              required
              rows={4}
              aria-invalid={Boolean(fieldErrors.requirements)}
              value={requirements}
              onChange={(e) => {
                setFieldErrors((prev) => ({ ...prev, requirements: "" }));
                setRequirements(e.target.value);
              }}
              placeholder="Web design, booking workflow, and CRM integration"
            />
            <FieldError message={fieldErrors.requirements} />
          </div>
          <div className="flex items-center gap-2 pt-2">
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? "Saving..." : "Save Client Lead"}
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

      {/* Lead Detail Drawer */}
      <SlideOverDrawer
        open={Boolean(selectedLead)}
        onClose={() => setSelectedLead(null)}
        title={selectedLead?.company_name ?? "Client Lead"}
        subtitle={selectedLead?.contact_name}
      >
        {selectedLead ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={leadStatusTone(selectedLead.status)}>
                {formatLabel(selectedLead.status)}
              </Badge>
              <Badge tone="neutral">{formatLabel(selectedLead.source)}</Badge>
              {selectedLead.estimated_value_inr ? (
                <Badge tone="blue">
                  INR{" "}
                  {selectedLead.estimated_value_inr.toLocaleString("en-IN")}
                </Badge>
              ) : null}
            </div>

            <SurfaceTile className="space-y-2">
              <p className="caption-4 text-neutral-400">Contact Details</p>
              <p className="body-5 text-white">{selectedLead.contact_name}</p>
              {selectedLead.contact_email ? (
                <p className="caption-4 text-neutral-300">
                  {selectedLead.contact_email}
                </p>
              ) : null}
              {selectedLead.contact_phone ? (
                <p className="caption-4 font-mono text-neutral-300">
                  {selectedLead.contact_phone}
                </p>
              ) : null}
              <p className="caption-5 text-neutral-400">
                Follow up: {formatISTDate(selectedLead.next_follow_up_at)} ·
                Created: {formatISTDate(selectedLead.created_at)}
              </p>
            </SurfaceTile>

            <SurfaceTile className="space-y-1.5">
              <p className="caption-4 text-neutral-400">Requirements</p>
              <p className="body-6 text-neutral-200">
                {selectedLead.requirements}
              </p>
            </SurfaceTile>

            {canEdit && selectedLead.status !== "won" ? (
              <Button
                variant="accent"
                size="sm"
                disabled={convertingLeadId === selectedLead.id}
                onClick={() => void convertLeadToProject(selectedLead)}
              >
                {convertingLeadId === selectedLead.id
                  ? "Converting..."
                  : "Convert to Active Project"}
                <ArrowRight size={14} />
              </Button>
            ) : null}
          </div>
        ) : null}
      </SlideOverDrawer>
    </div>
  );
}
