import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classifyPromptComplexity,
  clearProviderModelCooldownsForTest,
  NVIDIA_FAST_MODEL,
  runProviderTurn,
  selectRoutedNvidiaModel,
} from "@/lib/ai/providers";
import { compressConversationHistory } from "@/lib/ai/orchestrator";
import { DEFAULT_NVIDIA_MODEL } from "@/lib/env";
import {
  buildServerTimingHeader,
  clearPerfSamplesForTest,
  computePercentile,
  getPerfSummarySnapshot,
  recordPerfSample,
} from "@/lib/perf/metrics";

const createMock = vi.fn();

vi.mock("openai", () => {
  return {
    default: class MockOpenAI {
      chat = {
        completions: {
          create: createMock,
        },
      };
    },
  };
});

afterEach(() => {
  createMock.mockReset();
  clearProviderModelCooldownsForTest();
  clearPerfSamplesForTest();
  vi.unstubAllEnvs();
});

describe("Performance telemetry & complexity-based AI routing", () => {
  it("computes P50/P95 percentiles, overall failure rate, and safe Server-Timing headers", () => {
    const samples = [10, 20, 30, 40, 50, 100, 120, 140, 200, 500];
    expect(computePercentile(samples, 0.5)).toBe(50);
    expect(computePercentile(samples, 0.95)).toBe(200);

    for (const ms of [12, 18, 25, 45, 95]) {
      recordPerfSample({
        requestId: `r-${ms}`,
        category: "ai",
        operation: "ai.turn",
        durationMs: ms,
        ttftMs: Math.round(ms * 0.4),
        retryCount: ms > 80 ? 1 : 0,
        ok: ms < 90,
      });
    }

    const snap = getPerfSummarySnapshot();
    expect(snap.totalSamples).toBe(5);
    expect(snap.failureRatePct).toBe(20);
    expect(snap.operations).toHaveLength(1);
    expect(snap.operations[0]!.p50Ms).toBe(25);
    expect(snap.operations[0]!.retries).toBe(1);
    expect(snap.operations[0]!.avgTtftMs).toBeGreaterThan(0);

    const header = buildServerTimingHeader([
      { name: "total;bad", durMs: 42.4 },
      { name: "db", durMs: -1 },
    ]);
    expect(header).toBe("total_bad;dur=42");
  });

  it("routes simple queries & synthesis turns to the fast NVIDIA model while reserving Nemotron-120B for complex actions", () => {
    expect(classifyPromptComplexity("Show overdue projects")).toBe("simple");
    expect(classifyPromptComplexity("What is Rahul currently working on?")).toBe(
      "simple"
    );
    expect(
      classifyPromptComplexity("Create a task for Rahul to finish homepage")
    ).toBe("complex");

    expect(
      selectRoutedNvidiaModel(DEFAULT_NVIDIA_MODEL, {
        complexity: "simple",
        isSynthesisTurn: false,
      })
    ).toBe(NVIDIA_FAST_MODEL);

    expect(
      selectRoutedNvidiaModel(DEFAULT_NVIDIA_MODEL, {
        complexity: "complex",
        isSynthesisTurn: true,
      })
    ).toBe(NVIDIA_FAST_MODEL);

    expect(
      selectRoutedNvidiaModel(DEFAULT_NVIDIA_MODEL, {
        complexity: "complex",
        isSynthesisTurn: false,
      })
    ).toBe(DEFAULT_NVIDIA_MODEL);

    // Explicit custom override must never be overridden by auto-routing
    expect(
      selectRoutedNvidiaModel("nvidia/custom-pinned-model", {
        complexity: "simple",
        isSynthesisTurn: true,
      })
    ).toBe("nvidia/custom-pinned-model");
  });

  it("compresses long conversation histories while preserving recent context verbatim", () => {
    const messages = Array.from({ length: 14 }, (_, idx) => ({
      role: (idx % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `Turn ${idx + 1} studio message content`,
    }));

    const compressed = compressConversationHistory(messages, 8);
    expect(compressed).toHaveLength(9);
    expect(compressed[0]!.content).toContain(
      "[Earlier conversation summary (6 earlier messages)]"
    );
    expect(compressed[1]!.content).toBe("Turn 7 studio message content");
    expect(compressed[8]!.content).toBe("Turn 14 studio message content");

    expect(compressConversationHistory(messages.slice(0, 6), 8)).toHaveLength(6);
  });

  it("streams token chunks incrementally and measures TTFT cleanly", async () => {
    vi.stubEnv("AI_PROVIDER", "nvidia");
    vi.stubEnv("NVIDIA_API_KEY", "nvapi-test-streaming-key");

    async function* fakeStream() {
      yield { choices: [{ delta: { content: "Studio " } }] };
      yield { choices: [{ delta: { content: "projects " } }] };
      yield { choices: [{ delta: { content: "are on track." } }] };
    }
    createMock.mockResolvedValueOnce(fakeStream());

    const streamed: string[] = [];
    const res = await runProviderTurn({
      provider: "nvidia",
      model: DEFAULT_NVIDIA_MODEL,
      systemPrompt: "sys",
      history: [],
      userMessage: "Any updates?",
      onToken: (delta) => streamed.push(delta),
    });

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        model: NVIDIA_FAST_MODEL,
        stream: true,
      }),
      expect.anything()
    );
    expect(streamed).toEqual(["Studio ", "projects ", "are on track."]);
    expect(res.text).toBe("Studio projects are on track.");
    expect(res.ttftMs).toBeTypeOf("number");
  });
});
