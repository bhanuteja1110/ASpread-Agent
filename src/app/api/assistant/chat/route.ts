import { NextResponse } from "next/server";
import { runAssistantTurn } from "@/lib/ai/orchestrator";
import { getProtectedRouteContext } from "@/lib/db/server-context";
import { assistantChatRequestSchema } from "@/lib/domain/schemas";
import { enforceRateLimit } from "@/lib/http/rate-limit";
import { apiErrorResponse, parseJsonBody } from "@/lib/http/responses";
import {
  buildServerTimingHeader,
  createCorrelationId,
  recordPerfSample,
} from "@/lib/perf/metrics";

export async function POST(request: Request) {
  const requestId = createCorrelationId("chat");
  const reqT0 = performance.now();

  try {
    const { actor, adminDb } = await getProtectedRouteContext("ai:chat");
    enforceRateLimit(`ai:chat:${actor.userId}`, 30, 60_000);

    const input = await parseJsonBody(request, assistantChatRequestSchema);
    const wantsStream =
      Boolean(input.stream) ||
      (request.headers.get("accept") ?? "").includes("text/event-stream");

    if (!wantsStream) {
      const turn = await runAssistantTurn({
        db: adminDb,
        actor,
        conversationId: input.conversationId,
        userMessage: input.message,
        requestId,
        abortSignal: request.signal,
      });

      const totalMs = performance.now() - reqT0;
      recordPerfSample({
        category: "api",
        operation: "POST /api/assistant/chat",
        durationMs: totalMs,
        ttftMs: turn.timings?.ttftMs,
        dbMs: turn.timings?.dbSetupMs,
        toolMs: turn.timings?.toolsMs,
        ok: true,
        requestId,
      });

      return NextResponse.json(turn, {
        headers: {
          "X-Request-Id": requestId,
          "Server-Timing": buildServerTimingHeader([
            { name: "total", durMs: totalMs },
            ...(turn.timings
              ? [
                  { name: "db", durMs: turn.timings.dbSetupMs },
                  { name: "llm", durMs: turn.timings.llmMs },
                  { name: "tools", durMs: turn.timings.toolsMs },
                ]
              : []),
          ]),
        },
      });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        const sendEvent = (event: Record<string, unknown>) => {
          if (closed || request.signal.aborted) return;
          try {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
            );
          } catch {
            closed = true;
          }
        };

        try {
          sendEvent({ type: "meta", requestId });
          const turn = await runAssistantTurn({
            db: adminDb,
            actor,
            conversationId: input.conversationId,
            userMessage: input.message,
            requestId,
            abortSignal: request.signal,
            onStatus: (stage) => sendEvent({ type: "status", stage }),
            onResetStream: () => sendEvent({ type: "reset" }),
            onToken: (delta) => sendEvent({ type: "token", delta }),
            onToolResults: (toolResults) =>
              sendEvent({ type: "tools", toolResults }),
          });

          recordPerfSample({
            category: "api",
            operation: "POST /api/assistant/chat#stream",
            durationMs: performance.now() - reqT0,
            ttftMs: turn.timings?.ttftMs,
            dbMs: turn.timings?.dbSetupMs,
            toolMs: turn.timings?.toolsMs,
            ok: true,
            requestId,
          });

          sendEvent({ type: "done", ...turn });
        } catch (err) {
          recordPerfSample({
            category: "api",
            operation: "POST /api/assistant/chat#stream",
            durationMs: performance.now() - reqT0,
            ok: false,
            requestId,
          });
          if (!request.signal.aborted) {
            const safeRes = apiErrorResponse(err);
            const payload = (await safeRes.json().catch(() => ({}))) as {
              error?: string;
              referenceId?: string;
            };
            sendEvent({
              type: "error",
              error:
                payload.error ??
                "Assistant request failed. Please try again.",
              referenceId: payload.referenceId,
            });
          }
        } finally {
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // stream already closed
            }
          }
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
        "X-Request-Id": requestId,
      },
    });
  } catch (error) {
    recordPerfSample({
      category: "api",
      operation: "POST /api/assistant/chat",
      durationMs: performance.now() - reqT0,
      ok: false,
      requestId,
    });
    return apiErrorResponse(error);
  }
}
