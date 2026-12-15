import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearProviderModelCooldownsForTest,
  formatProviderErrorMessage,
  getNvidiaCandidateModels,
  isRetryableUpstreamError,
  NVIDIA_FALLBACK_MODELS,
  runProviderTurn,
} from "@/lib/ai/providers";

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
  vi.unstubAllEnvs();
});

describe("NVIDIA NIM failover and error normalization", () => {
  it("detects JetStream 503 and timeout errors as retryable while failing fast on 401", () => {
    const jetstreamErr = Object.assign(
      new Error(
        '503 {"status":503,"title":"Service Unavailable","detail":"no JetStream ack within 5000 ms"}'
      ),
      { status: 503 }
    );
    expect(isRetryableUpstreamError(jetstreamErr)).toBe(true);

    const authErr = Object.assign(new Error("401 Invalid API key"), {
      status: 401,
    });
    expect(isRetryableUpstreamError(authErr)).toBe(false);
  });

  it("formats upstream JSON error details concisely and redacts key patterns", () => {
    const err = Object.assign(
      new Error(
        '503 {"status":503,"title":"Service Unavailable","detail":"no JetStream ack within 5000 ms using nvapi-secret123456"}'
      ),
      { status: 503 }
    );
    const formatted = formatProviderErrorMessage("nvidia", err, [
      "nvidia/nemotron-3-ultra-550b-a55b",
      "nvidia/nemotron-3.5-super-vl-120b-a12b",
    ]);
    expect(formatted).toContain("AI provider error (nvidia): 503 Service Unavailable: no JetStream ack within 5000 ms");
    expect(formatted).not.toContain("nvapi-secret123456");
    expect(formatted).toContain("[REDACTED]");
    expect(formatted).toContain("tried fallback chain:");
  });

  it("automatically fails over from JetStream 503 on legacy model and cools it down", async () => {
    vi.stubEnv("AI_PROVIDER", "nvidia");
    vi.stubEnv("NVIDIA_API_KEY", "nvapi-unit-test");

    createMock.mockImplementation(async (body: { model: string }) => {
      if (body.model === "nvidia/nemotron-3-ultra-550b-a55b") {
        throw Object.assign(
          new Error(
            '503 {"status":503,"title":"Service Unavailable","detail":"no JetStream ack within 5000 ms"}'
          ),
          { status: 503 }
        );
      }
      return {
        choices: [
          {
            message: {
              content: "Operational summary ready.",
              tool_calls: [],
            },
          },
        ],
      };
    });

    const first = await runProviderTurn({
      provider: "nvidia",
      model: "nvidia/nemotron-3-ultra-550b-a55b",
      systemPrompt: "You are ASpread AI.",
      history: [],
      userMessage: "Prepare today's report",
    });

    expect(first.text).toBe("Operational summary ready.");
    expect(first.modelUsed).toBe(NVIDIA_FALLBACK_MODELS[0]);
    expect(createMock).toHaveBeenCalledTimes(2);

    // Subsequent turns prioritize active healthy fallback before the cooled model
    const nextCandidates = getNvidiaCandidateModels("nvidia/nemotron-3-ultra-550b-a55b");
    expect(nextCandidates[0]).toBe(NVIDIA_FALLBACK_MODELS[0]);
    expect(nextCandidates[nextCandidates.length - 1]).toBe(
      "nvidia/nemotron-3-ultra-550b-a55b"
    );

    const second = await runProviderTurn({
      provider: "nvidia",
      model: "nvidia/nemotron-3-ultra-550b-a55b",
      systemPrompt: "You are ASpread AI.",
      history: [],
      userMessage: "Show active projects",
    });
    expect(second.modelUsed).toBe(NVIDIA_FALLBACK_MODELS[0]);
    expect(createMock).toHaveBeenCalledTimes(3);
  });

  it("does not fall back when NVIDIA returns 401 unauthorized", async () => {
    vi.stubEnv("AI_PROVIDER", "nvidia");
    vi.stubEnv("NVIDIA_API_KEY", "nvapi-bad");

    createMock.mockRejectedValue(
      Object.assign(new Error("401 Unauthorized"), { status: 401 })
    );

    await expect(
      runProviderTurn({
        provider: "nvidia",
        model: "nvidia/nemotron-3-ultra-550b-a55b",
        systemPrompt: "You are ASpread AI.",
        history: [],
        userMessage: "Hello",
      })
    ).rejects.toThrow("AI provider error (nvidia): 401 Unauthorized");

    expect(createMock).toHaveBeenCalledTimes(1);
  });
});
