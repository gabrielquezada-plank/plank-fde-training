const capabilities = [
  {
    title: "Requests, from intake to done",
    description:
      "A form any employee can use, a list the team works from, and a status on every request.",
  },
  {
    title: "Policies in one place",
    description:
      "The company's rules as plain documents, each owned by a team, readable by everyone.",
  },
  {
    title: "One console for the teams",
    description:
      "Operations, finance and support see their open work, by status and by priority, in one place.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-24 sm:py-32">
      <p className="text-sm text-muted">WorkBot</p>
      <h1 className="mt-4 max-w-2xl text-4xl font-bold tracking-tight text-balance sm:text-5xl">
        The assistant for the teams that keep a company running
      </h1>
      <p className="mt-6 max-w-xl text-lg leading-8 text-muted">
        WorkBot takes in the requests that operations, finance and support teams
        receive, keeps the company&apos;s policies where everyone can read them,
        and gives each team one place to work from.
      </p>
      <section
        aria-label="What WorkBot does"
        className="mt-16 grid gap-10 border-t border-border pt-10 sm:grid-cols-3"
      >
        {capabilities.map((capability) => (
          <div key={capability.title}>
            <h2 className="font-semibold">{capability.title}</h2>
            <p className="mt-2 text-sm leading-6 text-muted">
              {capability.description}
            </p>
          </div>
        ))}
      </section>
    </main>
  );
}
