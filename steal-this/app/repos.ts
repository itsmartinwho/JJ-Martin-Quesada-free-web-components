import type { RelicItem } from "@/components/relics/Relics.tsx";

/*
 * What the page lists, in order. `relic` picks the god that stands for each
 * (src/components/relics/relics.ts: listener, janus, eye, isle, kings, masks,
 * proteus, or shell for a plain black lens). `homepage` adds "See it live".
 * These are the repos the page was designed around.
 */
const gh = (name: string) => `https://github.com/itsmartinwho/${name}`;

export const repos: RelicItem[] = [
  { name: "clinical-decision-support-system-plus-medical-scribe", title: "Clinical automation", line: "Listens to the consultation and writes the doctor's notes.", url: gh("clinical-decision-support-system-plus-medical-scribe"), homepage: "https://foresight-cdss-mvp.vercel.app", relic: "listener" },
  { name: "prediction-market-arbitrage", title: "Polymarket arbitrage", line: "Spots Polymarket bets where yes and no cost under a dollar.", url: gh("prediction-market-arbitrage"), homepage: "https://prediction-market-arbitrage.vercel.app", relic: "janus" },
  { name: "psychiatry-pundit-scorer", title: "Psychiatry forecasting", line: "Scores who called psychiatry's future right, with every source.", url: gh("psychiatry-pundit-scorer"), homepage: "https://psych-forecast-ledger.vercel.app", relic: "eye" },
  { name: "apartment-hunter", title: "Apartment hunter", line: "Ranks New York rentals by what you care about, sunlight included.", url: gh("apartment-hunter"), homepage: null, relic: "isle" },
  { name: "career-compass", title: "Career compass", line: "Tell it what's wrong at work, and get three ways forward.", url: gh("career-compass"), homepage: null, relic: "kings" },
  { name: "pundit-accuracy-tracker", title: "Pundit evaluator", line: "How often pundits' predictions came true, on illustrative data.", url: gh("pundit-accuracy-tracker"), homepage: "https://pundit-accuracy-tracker.vercel.app", relic: "masks" },
  { name: "JJ-Martin-Quesada-free-web-components", title: "Free web components", line: "Animations and components from this site, free to drop into yours.", url: gh("JJ-Martin-Quesada-free-web-components"), homepage: null, relic: "proteus" },
];
