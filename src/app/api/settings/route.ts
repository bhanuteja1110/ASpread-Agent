import { NextResponse } from "next/server";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { updateBusinessSettingsSchema } from "@/lib/domain/schemas";
import { getIntegrationHealth } from "@/lib/env";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";
import { recordActionLog } from "@/lib/services/audit";

export async function GET() {
  try {
    const { actor, db } = await getProtectedRouteContext("projects:read");
    const [{ data: org }, { data: settings }, { data: permissions }] =
      await Promise.all([
        db
          .from("organizations")
          .select("*")
          .eq("id", actor.organizationId)
          .maybeSingle(),
        db
          .from("business_settings")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .maybeSingle(),
        db
          .from("ai_permissions")
          .select("*")
          .eq("organization_id", actor.organizationId)
          .order("role", { ascending: true }),
      ]);

    return NextResponse.json({
      organization: org,
      settings,
      permissions: permissions ?? [],
      integrationHealth: getIntegrationHealth(),
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("settings:manage");
    const input = await parseJsonBody(request, updateBusinessSettingsSchema);

    if (input.organizationName !== undefined) {
      if (actor.role !== "owner") {
        return NextResponse.json(
          { error: "Only studio owners can rename the organization" },
          { status: 403 }
        );
      }
      await adminDb
        .from("organizations")
        .update({ name: input.organizationName })
        .eq("id", actor.organizationId);
    }

    const patch: Record<string, unknown> = { updated_by: actor.userId };
    if (input.aiProvider !== undefined) patch.ai_provider = input.aiProvider;
    if (input.aiModel !== undefined) patch.ai_model = input.aiModel;
    if (input.whatsappEnabled !== undefined) {
      patch.whatsapp_enabled = input.whatsappEnabled;
    }
    if (input.whatsappPhoneNumberId !== undefined) {
      patch.whatsapp_phone_number_id = input.whatsappPhoneNumberId;
    }
    if (input.whatsappBusinessAccountId !== undefined) {
      patch.whatsapp_business_account_id = input.whatsappBusinessAccountId;
    }
    if (input.whatsappDefaultTemplate !== undefined) {
      patch.whatsapp_default_template = input.whatsappDefaultTemplate;
    }
    if (input.dailyReportTimeIst !== undefined) {
      patch.daily_report_time_ist = input.dailyReportTimeIst;
    }

    const { data: settings, error } = await adminDb
      .from("business_settings")
      .update(patch)
      .eq("organization_id", actor.organizationId)
      .select("*")
      .single();

    if (error) throw new Error(error.message);

    await recordActionLog(adminDb, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: "web",
      actionName: "settings.update",
      entityType: "business_settings",
      entityId: actor.organizationId,
      status: "success",
      inputSummary: patch,
    });

    return NextResponse.json({ settings });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
