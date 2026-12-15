import Link from "next/link";
import { Compass } from "@phosphor-icons/react/dist/ssr";
import { buttonClasses, Card } from "@/components/ui/primitives";

export default function NotFoundPage() {
  return (
    <main
      id="main-content"
      className="flex min-h-screen items-center justify-center bg-[#181818] p-4"
    >
      <Card className="w-full max-w-md space-y-4 text-center">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-[#313131] bg-[#272727] text-blue-400">
          <Compass size={20} />
        </div>
        <div className="space-y-1">
          <h1 className="heading-5 text-white">Page not found</h1>
          <p className="body-6 text-neutral-400">
            This page does not exist or is outside your workspace access.
          </p>
        </div>
        <Link
          href="/"
          className={buttonClasses({ variant: "primary", size: "sm" })}
        >
          Back to Overview
        </Link>
      </Card>
    </main>
  );
}
