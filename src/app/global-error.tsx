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
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-[#313131] bg-[#1F1F1F] p-6">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold text-white">
              Something went wrong
            </h1>
            <p className="text-sm text-neutral-300">
              An unexpected issue interrupted this view. Reload the workspace to
              continue.
            </p>
            {error.digest ? (
              <p className="pt-1 font-mono text-xs text-neutral-500">
                Reference: {error.digest}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={reset}
            className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#181818] hover:bg-neutral-200 cursor-pointer"
          >
            Reload Workspace
          </button>
        </div>
      </body>
    </html>
  );
}
