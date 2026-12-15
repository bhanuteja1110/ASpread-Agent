import { NextResponse } from "next/server";
import { z } from "zod";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import {
  registerTelegramContactSchema,
  uuidSchema,
} from "@/lib/domain/schemas";
import { apiErrorResponse } from "@/lib/http/responses";
import { recordActionLog } from "@/lib/services/audit";
import {
  normalizeTelegramChatId,
  normalizeTelegramUsername,
} from "@/lib/telegram/client";

const patchContactSchema = z.object({
  contactId: uuidSchema,
  isVerified: z.boolean().optional(),
  optedIn: z.boolean().optional(),
  userId: uuidSchema.optional().nullable(),
});

export async function GET() {
  try {
    const { actor, db } = await getProtectedRouteContext("team:read");
    const isAdminUp =
      actor.role === "owner" ||
      actor.role === "admin" ||
      actor.role === "manager";

    const query = db
      .from("telegram_contacts")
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
    const input = registerTelegramContactSchema.parse(body);

    const chatId = input.telegramChatId
      ? normalizeTelegramChatId(input.telegramChatId)
      : null;
    const username = input.telegramUsername
      ? normalizeTelegramUsername(input.telegramUsername)
      : null;

    let existingId: string | null = null;
    if (input.userId) {
      const { data: existingByUser } = await adminDb
        .from("telegram_contacts")
        .select("id")
        .eq("organization_id", actor.organizationId)
        .eq("user_id", input.userId)
        .maybeSingle();
      existingId = (existingByUser?.id as string | undefined) ?? null;
    }
    if (!existingId && chatId) {
      const { data: existingByChat } = await adminDb
        .from("telegram_contacts")
        .select("id")
        .eq("organization_id", actor.organizationId)
        .eq("telegram_chat_id", chatId)
        .maybeSingle();
      existingId = (existingByChat?.id as string | undefined) ?? null;
    }

    const rowPayload = {
      organization_id: actor.organizationId,
      user_id: input.userId ?? null,
      telegram_chat_id: chatId,
      telegram_username: username,
      display_name: input.displayName,
      is_verified: input.isVerified,
      verified_at: input.isVerified ? new Date().toISOString() : null,
      opted_in: input.optedIn,
    };

    const { data, error } = existingId
      ? await adminDb
          .from("telegram_contacts")
          .update(rowPayload)
          .eq("id", existingId)
          .select("*")
          .single()
      : await adminDb
          .from("telegram_contacts")
          .insert(rowPayload)
          .select("*")
          .single();

    if (error || !data) {
      throw new Error(error?.message ?? "Failed to save Telegram contact");
    }

    await recordActionLog(adminDb, {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      actorChannel: "web",
      actionName: "telegram.contact_upsert",
      entityType: "telegram_contact",
      entityId: data.id,
      status: "success",
      inputSummary: {
        chatId,
        username,
        isVerified: input.isVerified,
      },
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
      .from("telegram_contacts")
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
      actionName: "telegram.contact_update",
      entityType: "telegram_contact",
      entityId: data.id,
      status: "success",
      inputSummary: patch,
    });

    return NextResponse.json({ contact: data });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
