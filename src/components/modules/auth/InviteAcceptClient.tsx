"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck, UserPlus } from "@phosphor-icons/react";
import { safeFetchJson, validateOptionalPhone } from "@/lib/http/client";
import {
  Badge,
  Button,
  buttonClasses,
  Card,
  FieldError,
  InlineAlert,
  Input,
} from "@/components/ui/primitives";

interface InviteAcceptClientProps {
  token: string;
  valid: boolean;
  errorMessage?: string;
  invite?: {
    email: string;
    fullName: string;
    role: string;
    organizationName: string;
    phoneE164: string | null;
  };
}

export function InviteAcceptClient({
  token,
  valid,
  errorMessage,
  invite,
}: InviteAcceptClientProps) {
  const router = useRouter();
  const [fullName, setFullName] = useState(invite?.fullName ?? "");
  const [phoneE164, setPhoneE164] = useState(invite?.phoneE164 ?? "");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(errorMessage ?? null);
  const [done, setDone] = useState(false);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
    };
  }, []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError(null);

    const nextErrors: Record<string, string> = {};
    if (fullName.trim().length < 2) {
      nextErrors.fullName = "Enter your full name.";
    }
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
      const result = await safeFetchJson<{ ok?: boolean }>(
        "/api/auth/accept-invite",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token,
            fullName: fullName.trim(),
            password,
            phoneE164: phoneE164.trim(),
          }),
        }
      );

      if (!result.ok) {
        if (Object.keys(result.fieldErrors).length > 0) {
          setFieldErrors(result.fieldErrors);
        }
        setError(result.error ?? "Unable to activate account.");
        return;
      }

      setDone(true);
      redirectTimerRef.current = setTimeout(() => {
        router.push("/login");
      }, 1500);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      id="main-content"
      className="flex min-h-screen items-center justify-center bg-[#181818] p-4"
    >
      <Card className="w-full max-w-md space-y-5 p-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-500/40 bg-blue-600/20 text-blue-400">
            <ShieldCheck size={18} weight="bold" />
          </div>
          <span className="title-3 text-white">ASpread AI</span>
        </div>

        {!valid || !invite ? (
          <div className="space-y-4">
            <InlineAlert
              tone="error"
              message={
                error ??
                "This invitation link is invalid, expired, or already used."
              }
            />
            <Link
              href="/login"
              className={buttonClasses({ variant: "secondary", size: "sm" })}
            >
              Return to Sign In
            </Link>
          </div>
        ) : done ? (
          <InlineAlert
            tone="success"
            title="Account Ready"
            message="Your account is active. Redirecting to sign in..."
          />
        ) : (
          <form noValidate onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h1 className="title-2 text-white">
                  Join {invite.organizationName}
                </h1>
                <Badge tone="blue">{invite.role}</Badge>
              </div>
              <p className="body-6 text-neutral-400">{invite.email}</p>
            </div>

            {error ? <InlineAlert tone="error" message={error} /> : null}

            <div className="space-y-3">
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Full Name
                </label>
                <Input
                  required
                  aria-invalid={Boolean(fieldErrors.fullName)}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
                <FieldError message={fieldErrors.fullName} />
              </div>
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Phone Number (Optional)
                </label>
                <Input
                  aria-invalid={Boolean(fieldErrors.phoneE164)}
                  value={phoneE164}
                  onChange={(e) => setPhoneE164(e.target.value)}
                  placeholder="+919876543210"
                />
                <FieldError message={fieldErrors.phoneE164} />
              </div>
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Create Password
                </label>
                <Input
                  type="password"
                  required
                  minLength={8}
                  aria-invalid={Boolean(fieldErrors.password)}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                />
                <FieldError message={fieldErrors.password} />
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              className="w-full"
              disabled={loading}
            >
              <UserPlus size={16} />
              {loading ? "Activating..." : "Activate Account"}
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}
