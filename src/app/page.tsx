import Workspace from "@/components/Workspace";
import reference from "../../data/reference.json";
import { inbox, properties } from "@/lib/data";
import { matchAll, type Reference } from "@/lib/match";

export default function InboxPage() {
  // Matching is plain code, so it runs at build time on the server; no model calls here.
  const matches = matchAll(inbox.map((i) => ({ ...i, data: i.groundTruth })), reference as unknown as Reference);
  return <Workspace invoices={inbox} properties={properties} matches={matches} />;
}
