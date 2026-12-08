import Link from "next/link";

import { commit, environment } from "@/lib/config";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 px-6 py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>WorkBot</p>
        <p>
          <Link href="/admin/settings" className="hover:text-foreground">
            {environment} · <span className="font-mono">{commit}</span>
          </Link>
        </p>
      </div>
    </footer>
  );
}
