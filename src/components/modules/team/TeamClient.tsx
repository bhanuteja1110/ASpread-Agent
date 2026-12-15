"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CheckCircle,
  Copy,
  PaperPlaneTilt,
  TelegramLogo,
  UserPlus,
  UsersThree,
} from "@phosphor-icons/react";
import { formatISTDateTime } from "@/lib/domain/dates";
import {
  safeFetchJson,
  validateEmail,
  validateOptionalPhone,
} from "@/lib/http/client";
import { formatLabel } from "@/lib/utils";
import type {
  Invitation,
  MemberRole,
  TelegramContact,
} from "@/lib/domain/types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FieldError,
  InlineAlert,
  Input,
  Select,
  SurfaceTile,
} from "@/components/ui/primitives";
import { SlideOverDrawer, useToast } from "@/components/ui/overlays";

export interface TeamMemberView {
  userId: string;
  fullName: string;
  email: string;
  jobTitle: string | null;
  phoneE164: string | null;
  role: MemberRole;
  isActive: boolean;
  openTasks: number;
  telegramContact: TelegramContact | null;
}

export function TeamClient({
  initialMembers,
  initialInvitations,
  canManageTeam,
  canManageRoles,
  telegramMockMode,
}: {
  initialMembers: TeamMemberView[];
  initialInvitations: Invitation[];
  canManageTeam: boolean;
  canManageRoles: boolean;
  telegramMockMode: boolean;
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [members, setMembers] = useState(initialMembers);
  const [invitations, setInvitations] = useState(initialInvitations);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "manager" | "member">(
    "member"
  );
  const [inviteTitle, setInviteTitle] = useState("");
  const [invitePhone, setInvitePhone] = useState("");
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState<string | null>(
    null
  );
  const [copiedLink, setCopiedLink] = useState(false);

  const [tgMemberId, setTgMemberId] = useState(initialMembers[0]?.userId ?? "");
  const [tgChatId, setTgChatId] = useState("");
  const [tgUsername, setTgUsername] = useState("");
  const [tgMessage, setTgMessage] = useState(
    "Hello from ASpread AI! Your Telegram channel is connected."
  );

  const [busy, setBusy] = useState(false);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [testingUserId, setTestingUserId] = useState<string | null>(null);
  const [inviteErrors, setInviteErrors] = useState<Record<string, string>>({});
  const [tgFieldError, setTgFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function copyInviteUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      notify({
        tone: "success",
        title: "Onboarding link copied",
        description: "Share it securely with the invited employee.",
      });
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      notify({
        tone: "error",
        title: "Clipboard unavailable",
        description: "Copy the generated link manually.",
      });
    }
  }

  async function handleCreateInvite(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    setGeneratedInviteUrl(null);

    const nextErrs: Record<string, string> = {};
    if (inviteName.trim().length < 2) {
      nextErrs.fullName = "Enter the team member's full name.";
    }
    const emailErr = validateEmail(inviteEmail);
    if (emailErr) nextErrs.email = emailErr;
    const phoneErr = validateOptionalPhone(invitePhone);
    if (phoneErr) nextErrs.phoneE164 = phoneErr;

    if (Object.keys(nextErrs).length > 0) {
      setInviteErrors(nextErrs);
      return;
    }

    setInviteErrors({});
    setBusy(true);
    try {
      const result = await safeFetchJson<{
        invitation?: Invitation;
        inviteUrl?: string;
      }>("/api/team/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: inviteEmail.trim(),
          fullName: inviteName.trim(),
          role: inviteRole,
          jobTitle: inviteTitle.trim() || null,
          phoneE164: invitePhone.trim() || null,
        }),
      });
      if (!result.ok || !result.data?.invitation) {
        if (Object.keys(result.fieldErrors).length > 0) {
          setInviteErrors(result.fieldErrors);
        }
        setError(result.error ?? "Could not create invitation.");
        return;
      }
      const created = result.data.invitation;
      setInvitations((prev) => [created, ...prev]);
      setGeneratedInviteUrl(result.data.inviteUrl ?? null);
      setInviteEmail("");
      setInviteName("");
      setInviteTitle("");
      setInvitePhone("");
      setInviteOpen(false);
      setNotice("Invitation created. Share the onboarding link below.");
      notify({
        tone: "success",
        title: "Invitation created",
        description: created.email,
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleRoleChange(userId: string, role: MemberRole) {
    if (updatingUserId === userId) return;
    setError(null);
    setNotice(null);
    setUpdatingUserId(userId);
    const snapshot = members;
    setMembers((prev) =>
      prev.map((m) => (m.userId === userId ? { ...m, role } : m))
    );
    try {
      const result = await safeFetchJson("/api/team", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, role }),
      });
      if (!result.ok) {
        setMembers(snapshot);
        const msg = result.error ?? "Failed to update role.";
        setError(msg);
        notify({ tone: "error", title: "Role change blocked", description: msg });
        return;
      }
      setNotice("Updated member role.");
      notify({ tone: "success", title: `Role changed to ${formatLabel(role)}` });
      router.refresh();
    } finally {
      setUpdatingUserId(null);
    }
  }

  async function handleToggleActive(userId: string, isActive: boolean) {
    if (updatingUserId === userId) return;
    setError(null);
    setNotice(null);
    setUpdatingUserId(userId);
    const snapshot = members;
    setMembers((prev) =>
      prev.map((m) => (m.userId === userId ? { ...m, isActive } : m))
    );
    try {
      const result = await safeFetchJson("/api/team", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, isActive }),
      });
      if (!result.ok) {
        setMembers(snapshot);
        const msg = result.error ?? "Failed to update member status.";
        setError(msg);
        notify({ tone: "error", title: "Update failed", description: msg });
        return;
      }
      notify({
        tone: "success",
        title: isActive ? "Member reactivated" : "Member deactivated",
      });
      router.refresh();
    } finally {
      setUpdatingUserId(null);
    }
  }

  async function handleRegisterAndVerifyTelegram(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setNotice(null);
    setTgFieldError(null);

    const member = members.find((m) => m.userId === tgMemberId);
    if (!member) {
      setError("Select a team member.");
      return;
    }
    if (!tgChatId.trim() && !tgUsername.trim()) {
      setTgFieldError("Enter a Telegram @username or numeric Chat ID.");
      return;
    }

    setBusy(true);
    try {
      const result = await safeFetchJson<{ contact?: TelegramContact }>(
        "/api/telegram/contacts",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: member.userId,
            telegramChatId: tgChatId.trim() || null,
            telegramUsername: tgUsername.trim() || null,
            displayName: member.fullName,
            isVerified: true,
            optedIn: true,
          }),
        }
      );
      if (!result.ok || !result.data?.contact) {
        setError(result.error ?? "Could not save Telegram contact.");
        return;
      }
      const savedContact = result.data.contact;
      setMembers((prev) =>
        prev.map((m) =>
          m.userId === member.userId
            ? { ...m, telegramContact: savedContact }
            : m
        )
      );
      setNotice(`Saved Telegram details for ${member.fullName}.`);
      notify({
        tone: "success",
        title: "Telegram contact saved",
        description: member.fullName,
      });
      setTgChatId("");
      setTgUsername("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleSendTestTelegram(userId: string) {
    if (testingUserId === userId) return;
    setError(null);
    setNotice(null);
    setTestingUserId(userId);
    try {
      const result = await safeFetchJson<{
        ok?: boolean;
        deliveryMode?: string;
        status?: string;
      }>("/api/telegram/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipientUserId: userId,
          body: tgMessage.trim() || "Hello from ASpread AI.",
        }),
      });
      if (!result.ok || !result.data?.ok) {
        const msg = result.error ?? "Unable to send Telegram message.";
        setError(msg);
        notify({ tone: "error", title: "Message failed", description: msg });
        return;
      }
      const msg =
        result.data.deliveryMode === "mock"
          ? "Test message logged (Telegram sandbox mode)."
          : "Test message sent via Telegram.";
      setNotice(msg);
      notify({ tone: "success", title: "Message sent", description: msg });
      router.refresh();
    } finally {
      setTestingUserId(null);
    }
  }

  const verifiedCount = members.filter(
    (m) => m.telegramContact?.is_verified
  ).length;
  const activeCount = members.filter((m) => m.isActive).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="heading-4 text-white">Team</h1>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="neutral">
            Active: <span className="font-mono">{activeCount}/{members.length}</span>
          </Badge>
          <Badge tone="green">
            Telegram Verified: <span className="font-mono">{verifiedCount}</span>
          </Badge>
          {canManageTeam ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setError(null);
                setInviteOpen(true);
              }}
            >
              <UserPlus size={16} />
              Invite Member
            </Button>
          ) : null}
        </div>
      </div>

      {error ? <InlineAlert tone="error" message={error} /> : null}
      {notice ? <InlineAlert tone="success" message={notice} /> : null}
      {generatedInviteUrl ? (
        <SurfaceTile className="animate-aspread-scale flex flex-wrap items-center justify-between gap-3 border-blue-500/40">
          <div className="min-w-0 flex-1 space-y-1">
            <p className="caption-3 text-blue-300">
              Employee Onboarding Link
            </p>
            <p className="font-mono text-xs break-all text-white">
              {generatedInviteUrl}
            </p>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void copyInviteUrl(generatedInviteUrl)}
          >
            {copiedLink ? <Check size={14} /> : <Copy size={14} />}
            {copiedLink ? "Copied" : "Copy Link"}
          </Button>
        </SurfaceTile>
      ) : null}

      {/* Team Directory */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UsersThree size={18} className="text-blue-400" />
            <h2 className="title-3 text-white">
              Members ({members.length})
            </h2>
          </div>
          {canManageTeam && !canManageRoles ? (
            <Badge tone="neutral">Owner role required to change roles</Badge>
          ) : null}
        </div>

        {members.length === 0 ? (
          <EmptyState
            icon={<UsersThree size={20} />}
            title="No team members"
            description="Invite employees to start collaborating."
          />
        ) : (
          <div className="space-y-3">
            {(() => {
              const activeOwnerCount = members.filter(
                (m) => m.role === "owner" && m.isActive
              ).length;
              return members.map((member) => {
                const contact = member.telegramContact;
                const verified = Boolean(contact?.is_verified);
                const isLastActiveOwner =
                  member.role === "owner" &&
                  member.isActive &&
                  activeOwnerCount <= 1;
              const contactTag = contact?.telegram_username
                ? `@${contact.telegram_username}${contact.telegram_chat_id ? ` · ${contact.telegram_chat_id}` : " (awaiting /start)"}`
                : contact?.telegram_chat_id
                  ? `ID ${contact.telegram_chat_id}`
                  : "";
              return (
                <SurfaceTile
                  key={member.userId}
                  interactive
                  className="flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="body-4 text-white">{member.fullName}</p>
                      <Badge tone={member.isActive ? "green" : "red"}>
                        {member.isActive ? "Active" : "Inactive"}
                      </Badge>
                      <Badge tone="blue">
                        <span className="font-mono">{member.openTasks}</span>{" "}
                        open tasks
                      </Badge>
                      <Badge tone={verified ? "green" : "amber"}>
                        <TelegramLogo size={12} />
                        {verified
                          ? `Verified (${contactTag})`
                          : "Telegram Unlinked"}
                      </Badge>
                    </div>
                    <p className="caption-5 text-neutral-400">
                      {member.email}
                      {member.jobTitle ? ` · ${member.jobTitle}` : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canManageRoles ? (
                      <Select
                        aria-label={`Role for ${member.fullName}`}
                        title={
                          isLastActiveOwner
                            ? "Promote another member to Owner before changing the last Owner role"
                            : undefined
                        }
                        className="w-32"
                        disabled={
                          updatingUserId === member.userId || isLastActiveOwner
                        }
                        value={member.role}
                        onChange={(e) =>
                          void handleRoleChange(
                            member.userId,
                            e.target.value as MemberRole
                          )
                        }
                      >
                        <option value="owner">Owner</option>
                        <option value="admin">Admin</option>
                        <option value="manager">Manager</option>
                        <option value="member">Member</option>
                      </Select>
                    ) : (
                      <Badge tone="neutral">{formatLabel(member.role)}</Badge>
                    )}

                    {canManageTeam && verified ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={testingUserId === member.userId}
                        onClick={() => void handleSendTestTelegram(member.userId)}
                      >
                        <PaperPlaneTilt size={14} />
                        {testingUserId === member.userId
                          ? "Sending..."
                          : telegramMockMode
                            ? "Send Test"
                            : "Send Message"}
                      </Button>
                    ) : null}

                    {canManageTeam && member.role !== "owner" ? (
                      <Button
                        size="sm"
                        variant={member.isActive ? "danger" : "secondary"}
                        disabled={updatingUserId === member.userId}
                        onClick={() =>
                          void handleToggleActive(
                            member.userId,
                            !member.isActive
                          )
                        }
                      >
                        {member.isActive ? "Deactivate" : "Reactivate"}
                      </Button>
                    ) : null}
                  </div>
                </SurfaceTile>
              );
              });
            })()}
          </div>
        )}
      </Card>

      {canManageTeam ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-4">
            <div className="flex items-center gap-2">
              <TelegramLogo size={18} className="text-sky-400" />
              <h2 className="title-3 text-white">
                Connect Employee Telegram
              </h2>
            </div>
            <form
              noValidate
              onSubmit={handleRegisterAndVerifyTelegram}
              className="space-y-3"
            >
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Team Member
                </label>
                <Select
                  value={tgMemberId}
                  onChange={(e) => setTgMemberId(e.target.value)}
                >
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.fullName} ({m.email})
                    </option>
                  ))}
                </Select>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="caption-4 mb-1 block text-neutral-300">
                    Telegram Username
                  </label>
                  <Input
                    aria-invalid={Boolean(tgFieldError)}
                    value={tgUsername}
                    onChange={(e) => {
                      setTgFieldError(null);
                      setTgUsername(e.target.value);
                    }}
                    placeholder="@rahul_dev"
                  />
                </div>
                <div>
                  <label className="caption-4 mb-1 block text-neutral-300">
                    Chat ID (Optional)
                  </label>
                  <Input
                    aria-invalid={Boolean(tgFieldError)}
                    value={tgChatId}
                    onChange={(e) => {
                      setTgFieldError(null);
                      setTgChatId(e.target.value);
                    }}
                    placeholder="123456789"
                  />
                </div>
              </div>
              <FieldError message={tgFieldError} />
              <p className="caption-5 text-neutral-400">
                After saving a username, have the employee send{" "}
                <span className="font-mono text-white">/start</span> to{" "}
                <span className="font-mono text-blue-300">@aspread1_bot</span>{" "}
                to complete linking.
              </p>
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Test Message Text
                </label>
                <Input
                  value={tgMessage}
                  onChange={(e) => setTgMessage(e.target.value)}
                />
              </div>
              <Button type="submit" variant="primary" size="sm" disabled={busy}>
                <CheckCircle size={15} />
                {busy ? "Saving..." : "Save Telegram Contact"}
              </Button>
            </form>
          </Card>

          <Card className="space-y-4">
            <h2 className="title-3 text-white">Recent Invitations</h2>
            {invitations.length === 0 ? (
              <p className="body-6 text-neutral-400">
                No invitations sent yet.
              </p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {invitations.map((inv) => (
                  <SurfaceTile
                    key={inv.id}
                    className="flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="body-5 truncate text-white">
                        {inv.full_name} ({inv.email})
                      </p>
                      <p className="caption-5 text-neutral-400">
                        Role: {formatLabel(inv.role)} · Expires{" "}
                        {formatISTDateTime(inv.expires_at)}
                      </p>
                    </div>
                    <Badge tone={inv.accepted_at ? "green" : "amber"}>
                      {inv.accepted_at ? "Accepted" : "Pending"}
                    </Badge>
                  </SurfaceTile>
                ))}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* Invite Member Slide-Over Drawer */}
      <SlideOverDrawer
        open={inviteOpen && canManageTeam}
        onClose={() => setInviteOpen(false)}
        title="Invite Member"
      >
        <form noValidate onSubmit={handleCreateInvite} className="space-y-4">
          {error ? <InlineAlert tone="error" message={error} /> : null}
          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Full Name
            </label>
            <Input
              required
              aria-invalid={Boolean(inviteErrors.fullName)}
              value={inviteName}
              onChange={(e) => {
                setInviteErrors((prev) => ({ ...prev, fullName: "" }));
                setInviteName(e.target.value);
              }}
              placeholder="Rahul Sharma"
            />
            <FieldError message={inviteErrors.fullName} />
          </div>
          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Work Email
            </label>
            <Input
              type="email"
              required
              aria-invalid={Boolean(inviteErrors.email)}
              value={inviteEmail}
              onChange={(e) => {
                setInviteErrors((prev) => ({ ...prev, email: "" }));
                setInviteEmail(e.target.value);
              }}
              placeholder="rahul@aspread.studio"
            />
            <FieldError message={inviteErrors.email} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Role
              </label>
              <Select
                value={inviteRole}
                onChange={(e) =>
                  setInviteRole(
                    e.target.value as "admin" | "manager" | "member"
                  )
                }
              >
                <option value="member">Member</option>
                <option value="manager">Manager</option>
                <option value="admin">Admin</option>
              </Select>
            </div>
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Phone Number (Optional)
              </label>
              <Input
                aria-invalid={Boolean(inviteErrors.phoneE164)}
                value={invitePhone}
                onChange={(e) => {
                  setInviteErrors((prev) => ({ ...prev, phoneE164: "" }));
                  setInvitePhone(e.target.value);
                }}
                placeholder="+919876543210"
              />
              <FieldError message={inviteErrors.phoneE164} />
            </div>
          </div>
          <div>
            <label className="caption-4 mb-1 block text-neutral-300">
              Job Title (Optional)
            </label>
            <Input
              value={inviteTitle}
              onChange={(e) => setInviteTitle(e.target.value)}
              placeholder="Frontend Developer"
            />
          </div>
          <div className="flex items-center gap-2 pt-2">
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Creating Invite..." : "Generate Invite Link"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setInviteOpen(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      </SlideOverDrawer>
    </div>
  );
}
