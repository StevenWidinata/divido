import type { Metadata } from "next";
import { Suspense } from "react";
import { FriendView, FriendLoading, FriendMissing } from "@/components/friend-view";
import { getBill } from "@/lib/server/bills";
import { money } from "@/lib/money";
import { SLUG_RE, type SharedBill } from "@/lib/shared";

async function load(slug: string): Promise<SharedBill | null | "error"> {
  if (!SLUG_RE.test(slug)) return null;
  try {
    return await getBill(slug);
  } catch (e) {
    console.error("/b/[slug]:", e);
    return "error";
  }
}

export async function generateMetadata(props: PageProps<"/b/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const bill = await load(slug);
  // Bills are private to whoever has the link: keep them out of search and
  // don't hand the URL to other sites in the Referer header.
  const robots = { index: false, follow: false };
  const referrer = "no-referrer" as const;
  if (!bill || bill === "error") return { title: "Tagihan patungan", robots, referrer };
  const s = bill.snapshot;
  const where = s.merchant ? `Patungan ${s.merchant}` : "Patungan makan";
  return {
    title: where,
    description: `Total ${money(s.total, s.currency)} dibagi ${s.people.length} orang. Buka untuk lihat bagianmu dan tandai sudah transfer.`,
    robots,
    referrer,
  };
}

export default function SharedBillPage(props: PageProps<"/b/[slug]">) {
  return (
    <Suspense fallback={<FriendLoading />}>
      <Loaded params={props.params} />
    </Suspense>
  );
}

async function Loaded({ params }: { params: PageProps<"/b/[slug]">["params"] }) {
  const { slug } = await params;
  const bill = await load(slug);
  if (bill === "error") return <FriendMissing reason="error" />;
  if (!bill) return <FriendMissing reason="missing" />;
  return <FriendView slug={slug} initial={bill} />;
}
