import { strToU8, zipSync } from "fflate";

/** A zip whose parts have these names, for tests. */
export const zipOf = (...names: string[]) =>
  zipSync(Object.fromEntries(names.map((name) => [name, strToU8("<xml/>")])));
