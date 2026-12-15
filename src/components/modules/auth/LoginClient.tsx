"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { LockKey, ShieldCheck, WarningCircle } from "@phosphor-icons/react";
import { createSupabaseBrowserClient } from "@/lib/db/supabase-browser";
import type { IntegrationHealthSnapshot } from "@/lib/env";
import {
  safeFetchJson,
  validateEmail,
  validateOptionalPhone,
} from "@/lib/http/client";
import {
  Button,
  Card,
  FieldError,
  InlineAlert,
  Input,
  SurfaceTile,
} from "@/components/ui/primitives";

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
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  function clearFieldError(name: string) {
    setFieldErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  }

  async function handleSignIn(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setSuccessMsg(null);

    const nextErrors: Record<string, string> = {};
    const emailErr = validateEmail(email);
    if (emailErr) nextErrors.email = emailErr;
    if (!password) nextErrors.password = "Password is required.";
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setLoading(true);

    try {
      const supabase = createSupabaseBrowserClient();
      if (!supabase) {
        setError(
          "Workspace sign in is temporarily unavailable. Contact your administrator."
        );
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (signInError) {
        setError(
          signInError.message === "Invalid login credentials"
            ? "Incorrect email or password. Check your details and try again."
            : signInError.message
        );
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError("Connection error while signing in. Try again.");
    } finally {
      setLoading(false);
    }
  }

  async function handleBootstrapOwner(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setSuccessMsg(null);

    const nextErrors: Record<string, string> = {};
    if (organizationName.trim().length < 2) {
      nextErrors.organizationName = "Enter a workspace name.";
    }
    if (fullName.trim().length < 2) {
      nextErrors.fullName = "Enter your full name.";
    }
    const emailErr = validateEmail(email);
    if (emailErr) nextErrors.email = emailErr;
    const phoneErr = validateOptionalPhone(phoneE164);
    if (phoneErr) nextErrors.phoneE164 = phoneErr;
    if (password.length < 8) {
      nextErrors.password = "Password must be at least 8 characters.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    setLoading(true);
    try {
      const result = await safeFetchJson<{ message?: string }>(
        "/api/auth/bootstrap-owner",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            organizationName: organizationName.trim(),
            fullName: fullName.trim(),
            email: email.trim(),
            password,
            phoneE164: phoneE164.trim(),
          }),
        }
      );

      if (!result.ok) {
        if (Object.keys(result.fieldErrors).length > 0) {
          setFieldErrors(result.fieldErrors);
        }
        setError(result.error ?? "Could not create workspace.");
        return;
      }

      setSuccessMsg(
        result.data?.message ??
          "Workspace created. Sign in with your new account."
      );
      setMode("signin");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      id="main-content"
      className="flex min-h-screen items-center justify-center bg-[#181818] p-4 sm:p-8"
    >
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-blue-500/40 bg-blue-600/20 text-blue-400">
            <ShieldCheck size={20} weight="bold" />
          </div>
          <span className="title-1 text-white">ASpread AI</span>
        </div>

        <Card className="space-y-5 p-6">
          {!health.supabaseConfigured ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <WarningCircle size={20} className="text-amber-400" />
                <h1 className="title-2 text-white">Setup incomplete</h1>
              </div>
              <p className="body-6 text-neutral-300">
                Database credentials are missing for this deployment. Add your
                workspace connection keys and reload.
              </p>
              <SurfaceTile className="space-y-1 font-mono text-xs text-neutral-400">
                <p>NEXT_PUBLIC_SUPABASE_URL</p>
                <p>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</p>
                <p>SUPABASE_SECRET_KEY</p>
              </SurfaceTile>
            </div>
          ) : mode === "bootstrap" ? (
            <form
              noValidate
              onSubmit={handleBootstrapOwner}
              className="space-y-4"
            >
              <div className="space-y-1">
                <h1 className="title-2 text-white">Create Owner Workspace</h1>
                <p className="body-6 text-neutral-400">
                  Set up your organization owner account to begin.
                </p>
              </div>

              {error ? <InlineAlert tone="error" message={error} /> : null}
              {successMsg ? (
                <InlineAlert tone="success" message={successMsg} />
              ) : null}

              <div className="space-y-3">
                <div>
                  <label className="caption-4 mb-1 block text-neutral-300">
                    Workspace Name
                  </label>
                  <Input
                    required
                    aria-invalid={Boolean(fieldErrors.organizationName)}
                    value={organizationName}
                    onChange={(e) => {
                      clearFieldError("organizationName");
                      setOrganizationName(e.target.value);
                    }}
                    placeholder="ASpread Studio"
                  />
                  <FieldError message={fieldErrors.organizationName} />
                </div>
                <div>
                  <label className="caption-4 mb-1 block text-neutral-300">
                    Full Name
                  </label>
                  <Input
                    required
                    aria-invalid={Boolean(fieldErrors.fullName)}
                    value={fullName}
                    onChange={(e) => {
                      clearFieldError("fullName");
                      setFullName(e.target.value);
                    }}
                    placeholder="Aarav Mehta"
                  />
                  <FieldError message={fieldErrors.fullName} />
                </div>
                <div>
                  <label className="caption-4 mb-1 block text-neutral-300">
                    Work Email
                  </label>
                  <Input
                    type="email"
                    required
                    aria-invalid={Boolean(fieldErrors.email)}
                    value={email}
                    onChange={(e) => {
                      clearFieldError("email");
                      setEmail(e.target.value);
                    }}
                    placeholder="owner@aspread.studio"
                  />
                  <FieldError message={fieldErrors.email} />
                </div>
                <div>
                  <label className="caption-4 mb-1 block text-neutral-300">
                    Phone Number (Optional)
                  </label>
                  <Input
                    aria-invalid={Boolean(fieldErrors.phoneE164)}
                    value={phoneE164}
                    onChange={(e) => {
                      clearFieldError("phoneE164");
                      setPhoneE164(e.target.value);
                    }}
                    placeholder="+919876543210"
                  />
                  <FieldError message={fieldErrors.phoneE164} />
                </div>
                <div>
                  <label className="caption-4 mb-1 block text-neutral-300">
                    Password
                  </label>
                  <Input
                    type="password"
                    required
                    minLength={8}
                    aria-invalid={Boolean(fieldErrors.password)}
                    value={password}
                    onChange={(e) => {
                      clearFieldError("password");
                      setPassword(e.target.value);
                    }}
                    placeholder="Minimum 8 characters"
                  />
                  <FieldError message={fieldErrors.password} />
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <Button
                  type="submit"
                  variant="primary"
                  className="w-full"
                  disabled={loading}
                >
                  <LockKey size={16} />
                  {loading ? "Creating workspace..." : "Create Workspace"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    setError(null);
                    setFieldErrors({});
                    setMode("signin");
                  }}
                >
                  Already set up? Sign in
                </Button>
              </div>
            </form>
          ) : (
            <form noValidate onSubmit={handleSignIn} className="space-y-4">
              <div className="space-y-1">
                <h1 className="title-2 text-white">Sign in to your account</h1>
                <p className="body-6 text-neutral-400">
                  Access is by invitation from your workspace owner.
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
                    aria-invalid={Boolean(fieldErrors.email)}
                    value={email}
                    onChange={(e) => {
                      clearFieldError("email");
                      setEmail(e.target.value);
                    }}
                    placeholder="name@aspread.studio"
                  />
                  <FieldError message={fieldErrors.email} />
                </div>
                <div>
                  <label className="caption-4 mb-1 block text-neutral-300">
                    Password
                  </label>
                  <Input
                    type="password"
                    required
                    autoComplete="current-password"
                    aria-invalid={Boolean(fieldErrors.password)}
                    value={password}
                    onChange={(e) => {
                      clearFieldError("password");
                      setPassword(e.target.value);
                    }}
                    placeholder="Enter your password"
                  />
                  <FieldError message={fieldErrors.password} />
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <Button
                  type="submit"
                  variant="primary"
                  className="w-full"
                  disabled={loading}
                >
                  <LockKey size={16} />
                  {loading ? "Signing in..." : "Sign In"}
                </Button>
                {!workspaceInitialized ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    onClick={() => {
                      setError(null);
                      setFieldErrors({});
                      setMode("bootstrap");
                    }}
                  >
                    Create initial workspace
                  </Button>
                ) : null}
              </div>
            </form>
          )}
        </Card>
      </div>
    </main>
  );
}
