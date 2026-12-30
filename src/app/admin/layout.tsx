import { Suspense } from "react";

import { AdminNav } from "@/app/admin/_components/admin-nav";
import { SiteHeader } from "@/components/site-header";
import { currentUser } from "@/lib/auth";

async function UserAdminNav() {
  return <AdminNav role={(await currentUser())?.role} />;
}

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <>
      <SiteHeader />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-6 py-10 sm:flex-row sm:py-16">
        <aside className="sm:w-48 sm:shrink-0">
          {/* The menu marks the current page, which a page with an id in its
              address knows only at request time: there the fallback waits too. */}
          <Suspense>
            <Suspense fallback={<AdminNav />}>
              <UserAdminNav />
            </Suspense>
          </Suspense>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </>
  );
}
