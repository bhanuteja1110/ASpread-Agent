import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { bootstrapOwnerSchema } from "@/lib/domain/schemas";
import { SAI_WORKFLOWS } from "@/lib/domain/workflows";
import { DEFAULT_AI_TOOL_MATRIX } from "@/lib/auth/permissions";
import { enforceRateLimit, getClientIp } from "@/lib/http/rate-limit";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";
import { getServerEnv } from "@/lib/env";
import type { AIToolName, MemberRole } from "@/lib/domain/types";

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "aspread-studio";
}

export async function POST(request: Request) {
  try {
    enforceRateLimit(`auth:bootstrap:${getClientIp(request)}`, 10, 60_000);
    const admin = createSupabaseAdminClient();
    if (!admin) {
      return NextResponse.json(
        {
          error:
            "Supabase credentials are not configured on the server yet. Add NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, and SUPABASE_SECRET_KEY in .env.local.",
        },
        { status: 503 }
      );
    }

    const input = await parseJsonBody(request, bootstrapOwnerSchema);

    // Enforce single-studio bootstrap: reject once any organization exists
    const { count, error: countError } = await admin
      .from("organizations")
      .select("id", { count: "exact", head: true });

    if (countError) {
      return NextResponse.json(
        {
          error: `Database check failed (${countError.message}). Ensure Supabase migrations have been applied.`,
        },
        { status: 500 }
      );
    }

    if ((count ?? 0) > 0) {
      return NextResponse.json(
        {
          error:
            "Workspace already initialized. New team members must join through an owner or admin invitation.",
        },
        { status: 403 }
      );
    }

    const { data: createdAuth, error: authCreateError } =
      await admin.auth.admin.createUser({
        email: input.email.toLowerCase(),
        password: input.password,
        email_confirm: true,
        app_metadata: {
          aspread_bootstrapped_owner: true,
        },
        user_metadata: {
          full_name: input.fullName,
        },
      });

    if (authCreateError || !createdAuth.user) {
      return NextResponse.json(
        { error: authCreateError?.message ?? "Failed to create owner user" },
        { status: 400 }
      );
    }

    const userId = createdAuth.user.id;
    const phone = input.phoneE164 ? input.phoneE164.trim() : null;
    const env = getServerEnv();

    const { data: org, error: orgError } = await admin
      .from("organizations")
      .insert({
        name: input.organizationName,
        slug: `${slugify(input.organizationName)}-${Date.now().toString(36).slice(-4)}`,
        timezone: "Asia/Kolkata",
      })
      .select("id, name, slug")
      .single();

    if (orgError || !org) {
      await admin.auth.admin.deleteUser(userId);
      return NextResponse.json(
        { error: orgError?.message ?? "Failed to create organization" },
        { status: 500 }
      );
    }

    await admin.from("profiles").upsert({
      id: userId,
      email: input.email.toLowerCase(),
      full_name: input.fullName,
      job_title: "Founder and Owner",
      phone_e164: phone,
    });

    await admin.from("memberships").insert({
      organization_id: org.id,
      user_id: userId,
      role: "owner",
      is_active: true,
    });

    if (phone) {
      await admin.from("whatsapp_contacts").insert({
        organization_id: org.id,
        user_id: userId,
        phone_e164: phone,
        display_name: input.fullName,
        is_verified: true,
        verified_at: new Date().toISOString(),
        opted_in: true,
      });
    }

    await admin.from("business_settings").insert({
      organization_id: org.id,
      ai_provider: env.aiProvider,
      ai_model:
        env.aiProvider === "openai"
          ? env.openaiModel
          : env.aiProvider === "anthropic"
            ? env.anthropicModel
            : env.aiProvider === "gemini"
              ? env.geminiModel
              : env.aiProvider === "nvidia"
                ? env.nvidiaModel
                : "deterministic-mock-v1",
      whatsapp_enabled: env.whatsappOutboundConfigured,
      whatsapp_phone_number_id: env.whatsappPhoneNumberId || null,
      whatsapp_business_account_id: env.whatsappBusinessAccountId || null,
      whatsapp_default_template: "aspread_task_notification",
      daily_report_time_ist: "19:00",
      updated_by: userId,
    });

    const permissionRows: Array<{
      organization_id: string;
      role: MemberRole;
      tool_name: AIToolName;
      allowed: boolean;
      requires_owner_approval: boolean;
      updated_by: string;
    }> = [];

    for (const [role, tools] of Object.entries(DEFAULT_AI_TOOL_MATRIX)) {
      for (const [toolName, policy] of Object.entries(tools)) {
        permissionRows.push({
          organization_id: org.id,
          role: role as MemberRole,
          tool_name: toolName as AIToolName,
          allowed: policy.allowed,
          requires_owner_approval: policy.requiresOwnerApproval,
          updated_by: userId,
        });
      }
    }
    await admin.from("ai_permissions").insert(permissionRows);

    await admin.from("automation_configs").insert(
      SAI_WORKFLOWS.map((wf) => ({
        organization_id: org.id,
        workflow_code: wf.workflow_code,
        name: wf.name,
        description: wf.description,
        schedule_label: wf.schedule_label,
        trigger_type: wf.trigger_type,
        is_enabled: wf.default_enabled,
        updated_by: userId,
      }))
    );

    await admin.from("action_logs").insert({
      organization_id: org.id,
      actor_user_id: userId,
      actor_channel: "web",
      action_name: "workspace.bootstrap_owner",
      entity_type: "organization",
      entity_id: org.id,
      status: "success",
      input_summary: { organizationName: input.organizationName },
      output_summary: { ownerEmail: input.email.toLowerCase() },
    });

    return NextResponse.json(
      {
        ok: true,
        organization: org,
        message: "Owner account and studio workspace created. You can now sign in.",
      },
      { status: 201 }
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
