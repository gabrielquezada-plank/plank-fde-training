import type { Metadata } from "next";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { commit, environment } from "@/lib/config";
import { SignedIn } from "@/components/signed-in";

export const metadata: Metadata = {
  title: "Settings",
  description: "The environment and commit this copy of WorkBot runs.",
};

const environmentBadge = {
  production: "default",
  preview: "secondary",
  development: "outline",
} as const;

export default function SettingsPage() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
      <SignedIn role="viewer">
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Deployment</CardTitle>
            <CardDescription>
              Where this copy of WorkBot is running.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-3">
              <dt className="text-muted-foreground">Environment</dt>
              <dd>
                <Badge variant={environmentBadge[environment]}>
                  {environment}
                </Badge>
              </dd>
              <dt className="text-muted-foreground">Commit</dt>
              <dd className="font-mono">{commit}</dd>
            </dl>
          </CardContent>
        </Card>
      </SignedIn>
    </>
  );
}
