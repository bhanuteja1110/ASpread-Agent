"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle,
  LockKey,
  ShieldCheck,
  TerminalWindow,
  WarningCircle,
} from "@phosphor-icons/react";
import { createSupabaseBrowserClient } from "@/lib/db/supabase-browser";
import {
  Badge,
  Button,
  Card,
  InlineAlert,
  Input,
  SurfaceTile,
} from "@/components/ui/primitives";
import type { IntegrationHealthSnapshot } from "@/lib/env";

interface LoginClientProps {
  workspaceInitialized: boolean;
  health: IntegrationHealthSnapshot;
  initialError?: string;
}

export function LoginClient({
  workspaceInitialized,
  health,
  initialError,
}: LoginClientProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "bootstrap">(
    health.supabaseConfigured && !workspaceInitialized ? "bootstrap" : "signin"
  );

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [organizationName, setOrganizationName] = useState("ASpread Studio");
  const [fullName, setFullName] = useState("");
  const [phoneE164, setPhoneE164] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleSignIn(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        setError("Supabase public credentials are not configured in .env.local.");
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (signInError) {
        setError(signInError.message);
        return;
      }

      router.push("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setLoading(false);
    }
  }

  async function handleBootstrapOwner(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      const response = await fetch("/api/auth/bootstrap-owner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationName,
          fullName,
          email,
          password,
          phoneE164,
        }),
      });

      const payload = (await response.json()) as {
        error?: string;
        message?: string;
      };

      if (!response.ok) {
        setError(payload.error ?? "Could not initialize owner workspace.");
        return;
      }

      setSuccessMsg(
        payload.message ??
          "Owner workspace initialized. Sign in with your new credentials."
      );
      setMode("signin");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Initialization failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      id="main-content"
      className="flex min-h-screen items-center justify-center bg-[#181818] p-4 sm:p-8"
    >
      <div className="w-full max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-500/40 bg-blue-600/20 text-blue-400">
                <ShieldCheck size={18} weight="bold" />
              </div>
              <span className="title-3 text-white">ASpread AI</span>
              <Badge tone="blue">Text and Telegram Only</Badge>
            </div>
            <h1 className="heading-4 text-white">
              Studio Operations Control Center
            </h1>
            <p className="body-6 text-neutral-400">
              Authorized team access for ASpread Studio projects, tasks,
              Telegram communications, and operational automations.
            </p>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-5">
          <Card className="space-y-4 lg:col-span-3">
            {!health.supabaseConfigured ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <WarningCircle size={20} className="text-amber-400" />
                  <h2 className="title-2 text-white">
                    Environment Configuration Required
                  </h2>
                </div>
                <p className="body-6 text-neutral-300">
                  Supabase project credentials are not connected yet. Copy{" "}
                  <code className="font-mono text-xs text-blue-300">
                    .env.example
                  </code>{" "}
                  to{" "}
                  <code className="font-mono text-xs text-blue-300">
                    .env.local
                  </code>
                  , add your Supabase keys, apply the SQL migrations in{" "}
                  <code className="font-mono text-xs text-blue-300">
                    supabase/migrations
                  </code>
                  , and restart the Next.js server.
                </p>
                <SurfaceTile className="space-y-2 font-mono text-xs text-neutral-300">
                  <p>NEXT_PUBLIC_SUPABASE_URL=...</p>
                  <p>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...</p>
                  <p>SUPABASE_SECRET_KEY=...</p>
                </SurfaceTile>
              </div>
            ) : mode === "bootstrap" ? (
              <form onSubmit={handleBootstrapOwner} className="space-y-4">
                <div className="space-y-1">
                  <h2 className="title-2 text-white">
                    Create Initial Owner Workspace
                  </h2>
                  <p className="body-6 text-neutral-400">
                    No organization exists yet. Create the primary studio owner
                    account to unlock invite only employee onboarding.
                  </p>
                </div>

                {error ? <InlineAlert tone="error" message={error} /> : null}
                {successMsg ? (
                  <InlineAlert tone="success" message={successMsg} />
                ) : null}

                <div className="space-y-3">
                  <div>
                    <label className="caption-4 mb-1 block text-neutral-300">
                      Organization Name
                    </label>
                    <Input
                      required
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                      placeholder="ASpread Studio"
                    />
                  </div>
                  <div>
                    <label className="caption-4 mb-1 block text-neutral-300">
                      Owner Full Name
                    </label>
                    <Input
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Aarav Mehta"
                    />
                  </div>
                  <div>
                    <label className="caption-4 mb-1 block text-neutral-300">
                      Work Email
                    </label>
                    <Input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@aspread.studio"
                    />
                  </div>
                  <div>
                    <label className="caption-4 mb-1 block text-neutral-300">
                      Contact Number (Optional E.164)
                    </label>
                    <Input
                      value={phoneE164}
                      onChange={(e) => setPhoneE164(e.target.value)}
                      placeholder="+919876543210"
                    />
                  </div>
                  <div>
                    <label className="caption-4 mb-1 block text-neutral-300">
                      Password (Minimum 8 Characters)
                    </label>
                    <Input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter a strong password"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Button type="submit" variant="primary" disabled={loading}>
                    <LockKey size={16} />
                    {loading ? "Initializing..." : "Initialize Studio Owner"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setMode("signin")}
                  >
                    Already initialized? Sign in
                  </Button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSignIn} className="space-y-4">
                <div className="space-y-1">
                  <h2 className="title-2 text-white">Sign In to ASpread AI</h2>
                  <p className="body-6 text-neutral-400">
                    Team access is invitation based. Contact your studio owner
                    if you need an onboarding link.
                  </p>
                </div>

                {error ? <InlineAlert tone="error" message={error} /> : null}
                {successMsg ? (
                  <InlineAlert tone="success" message={successMsg} />
                ) : null}

                <div className="space-y-3">
                  <div>
                    <label className="caption-4 mb-1 block text-neutral-300">
                      Work Email
                    </label>
                    <Input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@aspread.studio"
                    />
                  </div>
                  <div>
                    <label className="caption-4 mb-1 block text-neutral-300">
                      Password
                    </label>
                    <Input
                      type="password"
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Button type="submit" variant="primary" disabled={loading}>
                    <LockKey size={16} />
                    {loading ? "Signing in..." : "Sign In"}
                  </Button>
                  {!workspaceInitialized ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setMode("bootstrap")}
                    >
                      First time setup
                    </Button>
                  ) : null}
                </div>
              </form>
            )}
          </Card>

          <Card className="space-y-4 lg:col-span-2">
            <div className="flex items-center gap-2">
              <TerminalWindow size={18} className="text-blue-400" />
              <h2 className="title-3 text-white">Runtime Diagnostics</h2>
            </div>

            <div className="space-y-2">
              <StatusRow
                label="Supabase Auth and DB"
                ok={health.supabaseConfigured}
                okText="Connected"
                offText="Missing Keys"
              />
              <StatusRow
                label="Server Admin Key"
                ok={health.supabaseAdminConfigured}
                okText="Ready"
                offText="Missing Secret"
              />
              <StatusRow
                label="AI Provider"
                ok={health.aiProviderConfigured}
                okText={`${health.aiProvider} (${health.aiModel})`}
                offText={`Mock Mode (${health.aiModel})`}
              />
              <StatusRow
                label="Telegram Bot API"
                ok={health.telegramOutboundConfigured}
                okText={
                  health.telegramWebhookConfigured
                    ? "Bot + Webhook Ready"
                    : "Bot Token Ready"
                }
                offText={
                  health.telegramMockMode ? "Dev Mock Mode" : "Unconfigured"
                }
              />
              <StatusRow
                label="n8n Webhook Auth"
                ok={health.n8nConfigured}
                okText="HMAC Ready"
                offText="Secret Unset"
              />
            </div>

            <SurfaceTile className="space-y-1">
              <p className="caption-3 text-neutral-300">Timezone Standard</p>
              <p className="body-6 text-neutral-400">
                Timestamps stored in UTC and displayed in{" "}
                <span className="font-mono text-white">{health.timezone}</span>.
              </p>
            </SurfaceTile>
          </Card>
        </div>
      </div>
    </main>
  );
}

function StatusRow({
  label,
  ok,
  okText,
  offText,
}: {
  label: string;
  ok: boolean;
  okText: string;
  offText: string;
}) {
  const displayValue = ok ? okText : offText;
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-[#313131] bg-[#272727] px-3 py-2">
      <span className="caption-4 shrink-0 text-neutral-300">{label}</span>
      <Badge tone={ok ? "green" : "amber"} className="min-w-0 max-w-[200px]">
        {ok ? <CheckCircle size={12} weight="fill" className="shrink-0" /> : null}
        <span className="truncate" title={displayValue}>
          {displayValue}
        </span>
      </Badge>
    </div>
  );
}
