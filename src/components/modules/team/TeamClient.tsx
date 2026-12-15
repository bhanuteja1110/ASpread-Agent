"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle,
  PaperPlaneTilt,
  TelegramLogo,
  UserPlus,
  UsersThree,
} from "@phosphor-icons/react";
import { formatISTDateTime } from "@/lib/domain/dates";
import { formatLabel } from "@/lib/utils";
import type { Invitation, MemberRole, TelegramContact } from "@/lib/domain/types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  InlineAlert,
  Input,
  Select,
  SurfaceTile,
} from "@/components/ui/primitives";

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

  const [tgMemberId, setTgMemberId] = useState(initialMembers[0]?.userId ?? "");
  const [tgChatId, setTgChatId] = useState("");
  const [tgUsername, setTgUsername] = useState("");
  const [tgMessage, setTgMessage] = useState(
    "Hello from ASpread AI! Your Telegram operations channel is connected."
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleCreateInvite(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setGeneratedInviteUrl(null);
    setBusy(true);
    try {
      const res = await fetch("/api/team/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: inviteEmail,
          fullName: inviteName,
          role: inviteRole,
          jobTitle: inviteTitle || null,
          phoneE164: invitePhone || null,
        }),
      });
      const data = (await res.json()) as {
        invitation?: Invitation;
        inviteUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.invitation) {
        setError(data.error ?? "Could not create invitation.");
        return;
      }
      setInvitations((prev) => [data.invitation!, ...prev]);
      setGeneratedInviteUrl(data.inviteUrl ?? null);
      setInviteEmail("");
      setInviteName("");
      setInviteTitle("");
      setInvitePhone("");
      setNotice("Invitation created. Share the one time onboarding link below.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleRoleChange(userId: string, role: MemberRole) {
    setError(null);
    setNotice(null);
    const res = await fetch("/api/team", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, role }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Failed to update role.");
      return;
    }
    setMembers((prev) =>
      prev.map((m) => (m.userId === userId ? { ...m, role } : m))
    );
    setNotice("Member role updated.");
    router.refresh();
  }

  async function handleToggleActive(userId: string, isActive: boolean) {
    setError(null);
    const res = await fetch("/api/team", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, isActive }),
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Failed to update active status.");
      return;
    }
    setMembers((prev) =>
      prev.map((m) => (m.userId === userId ? { ...m, isActive } : m))
    );
    router.refresh();
  }

  async function handleRegisterAndVerifyTelegram(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const member = members.find((m) => m.userId === tgMemberId);
    if (!member) {
      setError("Select a studio member.");
      return;
    }
    if (!tgChatId.trim() && !tgUsername.trim()) {
      setError("Enter a Telegram Chat ID or @username.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/telegram/contacts", {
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
      });
      const data = (await res.json()) as {
        contact?: TelegramContact;
        error?: string;
      };
      if (!res.ok || !data.contact) {
        setError(data.error ?? "Could not save Telegram contact.");
        return;
      }
      setMembers((prev) =>
        prev.map((m) =>
          m.userId === member.userId
            ? { ...m, telegramContact: data.contact! }
            : m
        )
      );
      setNotice(`Registered and verified Telegram for ${member.fullName}.`);
      setTgChatId("");
      setTgUsername("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleSendTestTelegram(userId: string) {
    setError(null);
    setNotice(null);
    const res = await fetch("/api/telegram/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        recipientUserId: userId,
        body: tgMessage,
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      deliveryMode?: string;
      status?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      setError(data.error ?? "Telegram test send failed.");
      return;
    }
    setNotice(
      data.deliveryMode === "mock"
        ? "Simulated Telegram message logged in development mock mode."
        : "Telegram message sent via official Bot API."
    );
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="heading-4 text-white">Team Management</h1>
          <p className="body-6 text-neutral-400">
            Manage studio roles, invitation only onboarding, workload, and
            verified Telegram employee accounts.
          </p>
        </div>

        {canManageTeam ? (
          <Button
            variant="primary"
            size="sm"
            onClick={() => setInviteOpen((prev) => !prev)}
          >
            <UserPlus size={16} />
            {inviteOpen ? "Close Invite Form" : "Invite Member"}
          </Button>
        ) : null}
      </div>

      {error ? <InlineAlert tone="error" message={error} /> : null}
      {notice ? <InlineAlert tone="success" message={notice} /> : null}
      {generatedInviteUrl ? (
        <SurfaceTile className="space-y-1 border-blue-500/40">
          <p className="caption-3 text-blue-300">
            One Time Employee Onboarding Link
          </p>
          <p className="font-mono text-xs break-all text-white">
            {generatedInviteUrl}
          </p>
        </SurfaceTile>
      ) : null}

      {inviteOpen && canManageTeam ? (
        <Card className="space-y-4">
          <h2 className="title-3 text-white">Invite Studio Member</h2>
          <form onSubmit={handleCreateInvite} className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Full Name
              </label>
              <Input
                required
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Rahul Sharma"
              />
            </div>
            <div>
              <label className="caption-4 mb-1 block text-neutral-300">
                Work Email
              </label>
              <Input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="rahul@aspread.studio"
              />
            </div>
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
                Contact Number (E.164, Optional)
              </label>
              <Input
                value={invitePhone}
                onChange={(e) => setInvitePhone(e.target.value)}
                placeholder="+919876543210"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="caption-4 mb-1 block text-neutral-300">
                Job Title (Optional)
              </label>
              <Input
                value={inviteTitle}
                onChange={(e) => setInviteTitle(e.target.value)}
                placeholder="Frontend Developer"
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? "Creating Invite..." : "Generate Invite Link"}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      {/* Team Directory */}
      <Card className="space-y-4">
        <div className="flex items-center gap-2">
          <UsersThree size={18} className="text-blue-400" />
          <h2 className="title-3 text-white">
            Studio Roster ({members.length})
          </h2>
        </div>

        {members.length === 0 ? (
          <EmptyState
            icon={<UsersThree size={20} />}
            title="No team members"
            description="Invite employees to start collaborating."
          />
        ) : (
          <div className="space-y-3">
            {members.map((member) => {
              const contact = member.telegramContact;
              const verified = Boolean(contact?.is_verified);
              const contactTag = contact?.telegram_username
                ? `@${contact.telegram_username}${contact.telegram_chat_id ? ` · ${contact.telegram_chat_id}` : " (awaiting /start)"}`
                : contact?.telegram_chat_id
                  ? `ID ${contact.telegram_chat_id}`
                  : "";
              return (
                <SurfaceTile
                  key={member.userId}
                  className="flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="body-4 text-white">{member.fullName}</p>
                      <Badge tone={member.isActive ? "green" : "red"}>
                        {member.isActive ? "Active" : "Inactive"}
                      </Badge>
                      <Badge tone="blue">{member.openTasks} open tasks</Badge>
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
                        className="w-32"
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
                        onClick={() => void handleSendTestTelegram(member.userId)}
                      >
                        <PaperPlaneTilt size={14} />
                        {telegramMockMode ? "Test TG (Mock)" : "Send TG Test"}
                      </Button>
                    ) : null}

                    {canManageTeam && member.role !== "owner" ? (
                      <Button
                        size="sm"
                        variant={member.isActive ? "danger" : "secondary"}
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
            })}
          </div>
        )}
      </Card>

      {canManageTeam ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="space-y-4">
            <div className="flex items-center gap-2">
              <TelegramLogo size={18} className="text-sky-400" />
              <h2 className="title-3 text-white">
                Register and Verify Employee Telegram
              </h2>
            </div>
            <form onSubmit={handleRegisterAndVerifyTelegram} className="space-y-3">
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
                    Telegram @username
                  </label>
                  <Input
                    value={tgUsername}
                    onChange={(e) => setTgUsername(e.target.value)}
                    placeholder="@rahul_dev"
                  />
                </div>
                <div>
                  <label className="caption-4 mb-1 block text-neutral-300">
                    Numeric Chat ID (Optional if @username given)
                  </label>
                  <Input
                    value={tgChatId}
                    onChange={(e) => setTgChatId(e.target.value)}
                    placeholder="123456789"
                  />
                </div>
              </div>
              <p className="caption-5 text-neutral-400">
                If you save only a Telegram @username, the employee simply sends{" "}
                <span className="font-mono text-white">/start</span> to your bot
                once to link their numeric chat_id automatically.
              </p>
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Test Notification Preview
                </label>
                <Input
                  value={tgMessage}
                  onChange={(e) => setTgMessage(e.target.value)}
                />
              </div>
              <Button type="submit" variant="primary" size="sm" disabled={busy}>
                <CheckCircle size={15} />
                Verify and Save Telegram Contact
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
              <div className="space-y-2">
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
    </div>
  );
}
