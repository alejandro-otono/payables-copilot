import { eur, inbox, properties } from "@/lib/data";

export default function InboxPage() {
  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-lg font-semibold">Inbox</h1>
        <p className="text-sm text-stone-600">{inbox.length} invoices across {properties.length} hotels</p>
      </div>
      <div className="overflow-x-auto rounded border border-stone-200 bg-white">
        <table className="w-full text-sm">
          <caption className="sr-only">Incoming supplier invoices</caption>
          <thead className="bg-stone-100 text-left text-xs uppercase tracking-wide text-stone-600">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Received</th>
              <th scope="col" className="px-3 py-2 font-medium">Hotel</th>
              <th scope="col" className="px-3 py-2 font-medium">Supplier</th>
              <th scope="col" className="px-3 py-2 font-medium">Invoice no.</th>
              <th scope="col" className="px-3 py-2 font-medium">PO</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Total</th>
              <th scope="col" className="px-3 py-2 font-medium">File</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {inbox.map((inv) => {
              const g = inv.groundTruth;
              return (
                <tr key={inv.id} className="hover:bg-stone-50">
                  <td className="px-3 py-2 whitespace-nowrap text-stone-700">{inv.receivedAt}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{g.billToProperty}</td>
                  <td className="px-3 py-2">{g.supplierName}</td>
                  <td className="px-3 py-2 font-mono text-xs">{g.invoiceNumber}</td>
                  <td className="px-3 py-2 font-mono text-xs">{g.poNumber ?? <span className="text-stone-500">none</span>}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">{eur(g.total)}</td>
                  <td className="px-3 py-2">
                    <a href={inv.file} className="text-blue-800 underline underline-offset-2 hover:text-blue-950">PDF</a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
