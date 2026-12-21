import type { Bill } from "./bill";
import { money } from "./money";
import type { Person } from "./people";
import type { SplitResult } from "./split";

const date = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" });

function fraction(n: number) {
  return n === 1 ? "" : ` (1/${n})`;
}

/** The message sent to the group chat. WhatsApp renders *text* as bold. */
export function shareText({
  bill,
  split,
  payer,
  transferInfo,
  link,
}: {
  bill: Bill;
  split: SplitResult;
  payer: Person | null;
  transferInfo: string;
  /** the shared page where friends see their part and tick it as paid */
  link?: string | null;
}) {
  const cur = bill.currency;
  const out: string[] = [];
  const where = bill.merchant ? `Patungan ${bill.merchant}` : "Patungan makan";
  out.push(`*${where}*, ${date.format(new Date(bill.scannedAt))}`);
  out.push(
    `Total ${money(split.payable, cur)}${payer ? `, dibayar ${payer.name}` : ""}${
      split.mode === "equal" ? `, dibagi rata ${split.shares.length} orang` : ""
    }`,
  );
  out.push("");

  for (const share of split.shares) {
    const paid = payer?.id === share.person.id ? " (sudah bayar ke kasir)" : "";
    out.push(`${share.person.name}: *${money(share.amount, cur)}*${paid}`);
    if (split.mode === "items") {
      for (const line of share.lines) {
        out.push(`  - ${line.name || "Item"}${fraction(line.sharedBy)}`);
      }
    }
  }

  if (split.mode === "items") {
    out.push("");
    out.push("Pajak, service dan diskon dibagi sesuai pesanan masing-masing.");
  }
  if (split.over > 0) {
    out.push(`Dibulatkan ke atas, terkumpul ${money(split.over, cur)} lebih dari tagihan.`);
  }
  if (payer && split.shares.length > 1) {
    out.push("");
    out.push(`Transfer ke ${payer.name}${transferInfo.trim() ? `: ${transferInfo.trim()}` : ""}`);
  } else if (transferInfo.trim()) {
    out.push("");
    out.push(`Transfer ke ${transferInfo.trim()}`);
  }
  if (link) {
    out.push("");
    out.push(`Rincian dan tandai sudah transfer: ${link}`);
  }
  // Intl puts a no-break space after "Rp"; plain spaces paste more predictably.
  return out.join("\n").replace(/\u00a0/g, " ");
}

export function whatsappUrl(text: string) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
