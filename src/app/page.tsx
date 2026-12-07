import Workspace from "@/components/Workspace";
import { inbox, properties } from "@/lib/data";

export default function InboxPage() {
  return <Workspace invoices={inbox} properties={properties} />;
}
