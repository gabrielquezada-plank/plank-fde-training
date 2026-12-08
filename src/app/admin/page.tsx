import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Admin",
  description: "An overview of the requests filed in WorkBot.",
};

export default function AdminPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        A summary of requests by status will appear here.
      </p>
    </>
  );
}
