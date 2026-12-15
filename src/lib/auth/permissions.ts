import type {
  AIToolName,
  AIPermission,
  ApprovalActionType,
  MemberRole,
  PermissionKey,
} from "@/lib/domain/types";

const ROLE_PERMISSIONS: Record<MemberRole, ReadonlySet<PermissionKey>> = {
  owner: new Set<PermissionKey>([
    "projects:read",
    "projects:write",
    "tasks:read",
    "tasks:write",
    "tasks:assign",
    "team:read",
    "team:manage",
    "roles:manage",
    "clients:read",
    "clients:write",
    "telegram:send",
    "reminders:schedule",
    "reports:generate",
    "automations:manage",
    "settings:manage",
    "approvals:decide",
    "ai:chat",
  ]),
  admin: new Set<PermissionKey>([
    "projects:read",
    "projects:write",
    "tasks:read",
    "tasks:write",
    "tasks:assign",
    "team:read",
    "team:manage",
    "clients:read",
    "clients:write",
    "telegram:send",
    "reminders:schedule",
    "reports:generate",
    "automations:manage",
    "settings:manage",
    "ai:chat",
  ]),
  manager: new Set<PermissionKey>([
    "projects:read",
    "projects:write",
    "tasks:read",
    "tasks:write",
    "tasks:assign",
    "team:read",
    "clients:read",
    "clients:write",
    "telegram:send",
    "reminders:schedule",
    "reports:generate",
    "ai:chat",
  ]),
  member: new Set<PermissionKey>([
    "projects:read",
    "tasks:read",
    "tasks:write",
    "team:read",
    "ai:chat",
  ]),
};

export const DEFAULT_AI_TOOL_MATRIX: Record<
  MemberRole,
  Record<AIToolName, { allowed: boolean; requiresOwnerApproval: boolean }>
> = {
  owner: {
    create_task: { allowed: true, requiresOwnerApproval: false },
    assign_task: { allowed: true, requiresOwnerApproval: false },
    update_task: { allowed: true, requiresOwnerApproval: false },
    get_tasks: { allowed: true, requiresOwnerApproval: false },
    get_project: { allowed: true, requiresOwnerApproval: false },
    create_project: { allowed: true, requiresOwnerApproval: false },
    update_project_status: { allowed: true, requiresOwnerApproval: false },
    get_team_status: { allowed: true, requiresOwnerApproval: false },
    schedule_reminder: { allowed: true, requiresOwnerApproval: false },
    create_lead: { allowed: true, requiresOwnerApproval: false },
    get_leads: { allowed: true, requiresOwnerApproval: false },
    send_telegram: { allowed: true, requiresOwnerApproval: false },
    generate_report: { allowed: true, requiresOwnerApproval: false },
    request_approval: { allowed: true, requiresOwnerApproval: false },
    search_knowledge: { allowed: true, requiresOwnerApproval: false },
  },
  admin: {
    create_task: { allowed: true, requiresOwnerApproval: false },
    assign_task: { allowed: true, requiresOwnerApproval: false },
    update_task: { allowed: true, requiresOwnerApproval: false },
    get_tasks: { allowed: true, requiresOwnerApproval: false },
    get_project: { allowed: true, requiresOwnerApproval: false },
    create_project: { allowed: true, requiresOwnerApproval: false },
    update_project_status: { allowed: true, requiresOwnerApproval: false },
    get_team_status: { allowed: true, requiresOwnerApproval: false },
    schedule_reminder: { allowed: true, requiresOwnerApproval: false },
    create_lead: { allowed: true, requiresOwnerApproval: false },
    get_leads: { allowed: true, requiresOwnerApproval: false },
    send_telegram: { allowed: true, requiresOwnerApproval: false },
    generate_report: { allowed: true, requiresOwnerApproval: false },
    request_approval: { allowed: true, requiresOwnerApproval: false },
    search_knowledge: { allowed: true, requiresOwnerApproval: false },
  },
  manager: {
    create_task: { allowed: true, requiresOwnerApproval: false },
    assign_task: { allowed: true, requiresOwnerApproval: false },
    update_task: { allowed: true, requiresOwnerApproval: false },
    get_tasks: { allowed: true, requiresOwnerApproval: false },
    get_project: { allowed: true, requiresOwnerApproval: false },
    create_project: { allowed: true, requiresOwnerApproval: false },
    update_project_status: { allowed: true, requiresOwnerApproval: false },
    get_team_status: { allowed: true, requiresOwnerApproval: false },
    schedule_reminder: { allowed: true, requiresOwnerApproval: false },
    create_lead: { allowed: true, requiresOwnerApproval: false },
    get_leads: { allowed: true, requiresOwnerApproval: false },
    send_telegram: { allowed: true, requiresOwnerApproval: false },
    generate_report: { allowed: true, requiresOwnerApproval: false },
    request_approval: { allowed: true, requiresOwnerApproval: false },
    search_knowledge: { allowed: true, requiresOwnerApproval: false },
  },
  member: {
    create_task: { allowed: false, requiresOwnerApproval: false },
    assign_task: { allowed: false, requiresOwnerApproval: false },
    update_task: { allowed: true, requiresOwnerApproval: false },
    get_tasks: { allowed: true, requiresOwnerApproval: false },
    get_project: { allowed: true, requiresOwnerApproval: false },
    create_project: { allowed: false, requiresOwnerApproval: false },
    update_project_status: { allowed: false, requiresOwnerApproval: false },
    get_team_status: { allowed: false, requiresOwnerApproval: false },
    schedule_reminder: { allowed: false, requiresOwnerApproval: false },
    create_lead: { allowed: false, requiresOwnerApproval: false },
    get_leads: { allowed: false, requiresOwnerApproval: false },
    send_telegram: { allowed: false, requiresOwnerApproval: false },
    generate_report: { allowed: false, requiresOwnerApproval: false },
    request_approval: { allowed: true, requiresOwnerApproval: false },
    search_knowledge: { allowed: true, requiresOwnerApproval: false },
  },
};

export const OWNER_APPROVAL_REQUIRED_ACTIONS: ReadonlySet<ApprovalActionType> =
  new Set<ApprovalActionType>([
    "quotation",
    "discount",
    "financial_commitment",
    "marketing_campaign",
    "permanent_deletion",
    "permission_change",
  ]);

export function hasPermission(role: MemberRole, key: PermissionKey): boolean {
  return ROLE_PERMISSIONS[role].has(key);
}

export function canManageRoles(role: MemberRole): boolean {
  return hasPermission(role, "roles:manage");
}

export function canDecideApprovals(role: MemberRole): boolean {
  return hasPermission(role, "approvals:decide");
}

export function resolveAIToolPermission(
  role: MemberRole,
  toolName: AIToolName,
  overrides: AIPermission[] = []
): { allowed: boolean; requiresOwnerApproval: boolean } {
  const override = overrides.find(
    (item) => item.role === role && item.tool_name === toolName
  );
  if (override) {
    // Safety invariant: members can never silently gain privileged deletion/role mutations
    if (role === "owner") {
      return {
        allowed: override.allowed,
        requiresOwnerApproval: false,
      };
    }
    return {
      allowed: override.allowed,
      requiresOwnerApproval: override.requires_owner_approval,
    };
  }
  return DEFAULT_AI_TOOL_MATRIX[role][toolName];
}

export function requiresOwnerApproval(actionType: ApprovalActionType): boolean {
  return OWNER_APPROVAL_REQUIRED_ACTIONS.has(actionType);
}
