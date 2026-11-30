import { Relics } from "@/components/relics/Relics.tsx";
import { repos } from "./repos";

/* The page: one relic for each repo in ./repos.ts. Edit that list to make it yours. */
export default function Page() {
  return <Relics items={repos} />;
}
