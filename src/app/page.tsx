import Workspace from "@/components/Workspace";
import reference from "../../data/reference.json";
import { inbox, properties } from "@/lib/data";
import { matchAll, type Reference } from "@/lib/match";
import { active, extractionFor } from "@/lib/readings";

export default function InboxPage() {
  // Claude's readings are saved in the repo (npm run extract) and matching is plain code,
  // so this page renders at build time and visitors never trigger an API call.
  const invoices = inbox.map(({ groundTruth, ...i }) => ({ ...i, extraction: extractionFor({ ...i, groundTruth }) }));
  const matches = matchAll(invoices.map((i) => ({ ...i, data: i.extraction.data })), reference as unknown as Reference);
  return <Workspace invoices={invoices} properties={properties} matches={matches} fieldAccuracy={active.eval?.fieldAccuracy ?? null} />;
}
