import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-5xl px-6 py-24 sm:py-32">
      <p className="text-sm text-muted">404</p>
      <h1 className="mt-4 text-4xl font-bold tracking-tight sm:text-5xl">
        Page not found
      </h1>
      <p className="mt-6 max-w-xl text-lg leading-8 text-muted">
        That page doesn&apos;t exist on the WorkBot site.
      </p>
      <Link
        href="/"
        className="mt-10 inline-block text-sm font-semibold underline underline-offset-4"
      >
        Back to WorkBot
      </Link>
    </main>
  );
}
