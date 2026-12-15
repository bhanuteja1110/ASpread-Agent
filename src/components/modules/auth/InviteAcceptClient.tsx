"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck, UserPlus } from "@phosphor-icons/react";
import {
  Badge,
  Button,
  buttonClasses,
  Card,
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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(errorMessage ?? null);
  const [done, setDone] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/accept-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          fullName,
          password,
          phoneE164,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Failed to activate invitation.");
        return;
      }
      setDone(true);
      setTimeout(() => {
        router.push("/login");
      }, 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Activation failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main
      id="main-content"
      className="flex min-h-screen items-center justify-center bg-[#181818] p-4"
    >
      <Card className="w-full max-w-md space-y-4">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-blue-500/40 bg-blue-600/20 text-blue-400">
            <ShieldCheck size={18} weight="bold" />
          </div>
          <span className="title-3 text-white">ASpread AI Invitation</span>
        </div>

        {!valid || !invite ? (
          <div className="space-y-4">
            <InlineAlert
              tone="error"
              message={
                error ??
                "This invitation link is invalid, expired, or has already been accepted."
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
            title="Account Activated"
            message="Your account is ready. Redirecting to sign in..."
          />
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h1 className="title-2 text-white">
                  Join {invite.organizationName}
                </h1>
                <Badge tone="blue">{invite.role}</Badge>
              </div>
              <p className="body-6 text-neutral-400">
                Invited email:{" "}
                <span className="font-mono text-white">{invite.email}</span>
              </p>
            </div>

            {error ? <InlineAlert tone="error" message={error} /> : null}

            <div className="space-y-3">
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Full Name
                </label>
                <Input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Contact Phone Number (E.164, Optional)
                </label>
                <Input
                  value={phoneE164}
                  onChange={(e) => setPhoneE164(e.target.value)}
                  placeholder="+919876543210"
                />
              </div>
              <div>
                <label className="caption-4 mb-1 block text-neutral-300">
                  Create Password (Minimum 8 Characters)
                </label>
                <Input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            </div>

            <Button type="submit" variant="primary" disabled={loading}>
              <UserPlus size={16} />
              {loading ? "Activating..." : "Activate Team Account"}
            </Button>
          </form>
        )}
      </Card>
    </main>
  );
}
