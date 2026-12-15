"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-[#181818] p-6 text-white">
        <div className="max-w-md space-y-4 rounded-2xl border border-[#313131] bg-[#1F1F1F] p-6">
          <h1 className="text-xl font-semibold">ASpread AI Application Error</h1>
          <p className="text-sm text-neutral-300">
            {error.message || "A critical application error occurred."}
          </p>
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#181818]"
          >
            Reload Application
          </button>
        </div>
      </body>
    </html>
  );
}
