import { NextResponse } from "next/server";
import { z } from "zod";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import {
  registerWhatsAppContactSchema,
  uuidSchema,
} from "@/lib/domain/schemas";
import { apiErrorResponse } from "@/lib/http/responses";
import { recordActionLog } from "@/lib/services/audit";
import { normalizeE164 } from "@/lib/whatsapp/client";

const patchContactSchema = z.object({
  contactId: uuidSchema,
  isVerified: z.boolean().optional(),
  optedIn: z.boolean().optional(),
  userId: uuidSchema.optional().nullable(),
});

export async function GET() {
  try {
    const { actor, db } = await getProtectedRouteContext("team:read");
    const isAdminUp = actor.role === "owner" || actor.role === "admin" || actor.role === "manager";

    const query = db
      .from("whatsapp_contacts")
      .select("*")
      .eq("organization_id", actor.organizationId)
      .order("created_at", { ascending: false });

    const { data, error } = isAdminUp
      ? await query
      : await query.eq("user_id", actor.userId);

    if (error) {
      throw new Error(error.message);
    }

    return NextResponse.json({ contacts: data ?? [] });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("team:manage");
    const body: unknown = await request.json();
    const input = registerWhatsAppContactSchema.parse(body);
    const phone = normalizeE164(input.phoneE164);

    const { data, error } = await adminDb
      .from("whatsapp_contacts")
      .upsert(
        {
          organization_id: actor.organizationId,
          user_id: input.userId ?? null,
          phone_e164: phone,
          display_name: input.displayName,
          is_verified: input.isVerified,
          verified_at: input.isVerified ? new Date().toISOString() : null,
          opted_in: input.optedIn,
        },
        { onConflict: "organization_id,phone_e164" }
      )
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(error?.message ?? "Failed to save WhatsApp contact");
    }

    await recordActionLog(adminDb, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: "web",
      actionName: "whatsapp.contact_upsert",
      entityType: "whatsapp_contact",
      entityId: data.id,
      status: "success",
      inputSummary: { phone, isVerified: input.isVerified },
    });

    return NextResponse.json({ contact: data }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const { actor, adminDb } = await getProtectedRouteContext("team:manage");
    const body: unknown = await request.json();
    const input = patchContactSchema.parse(body);

    const patch: Record<string, unknown> = {};
    if (input.isVerified !== undefined) {
      patch.is_verified = input.isVerified;
      patch.verified_at = input.isVerified ? new Date().toISOString() : null;
    }
    if (input.optedIn !== undefined) {
      patch.opted_in = input.optedIn;
    }
    if (input.userId !== undefined) {
      patch.user_id = input.userId;
    }

    const { data, error } = await adminDb
      .from("whatsapp_contacts")
      .update(patch)
      .eq("id", input.contactId)
      .eq("organization_id", actor.organizationId)
      .select("*")
      .maybeSingle();

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message ?? "Contact not found" },
        { status: error ? 500 : 404 }
      );
    }

    await recordActionLog(adminDb, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: "web",
      actionName: "whatsapp.contact_verify",
      entityType: "whatsapp_contact",
      entityId: input.contactId,
      status: "success",
      inputSummary: patch,
    });

    return NextResponse.json({ contact: data });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
