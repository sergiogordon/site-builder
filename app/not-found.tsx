import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { rootUrl } from "@/lib/hosts";
export default function NotFound() {
  return <main className="entry-sheet px-6 py-20"><div className="mx-auto w-full max-w-lg">
    <p className="folio-kicker">404 / Address not found</p><h1 className="entry-title">Nothing at this address.</h1>
    <p className="mt-4 max-w-md leading-relaxed text-muted-foreground">Check the link for a typo. If it’s a private estimate, use the complete address the business shared with you.</p>
    <Link href={rootUrl("/")} className="btn-ghost mt-6"><ArrowLeft aria-hidden size={16} /> Back to CrewLanding</Link>
  </div></main>;
}
