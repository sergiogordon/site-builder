import Link from "next/link";
import { Suspense } from "react";
import { SignInForms } from "./sign-in-forms";
import { getSession } from "@/lib/auth";
import { redirect } from "next/navigation";
import { PageSkeleton } from "@/components/skeleton";

export const metadata = { title: "Workspace access · CrewLanding" };
export default function SignInPage() {
  return <main className="entry-sheet px-5 py-12">
    <div className="mx-auto grid w-full max-w-5xl items-center gap-10 lg:grid-cols-[1fr_1.12fr] lg:gap-20">
      <section className="folio-enter">
        <Link href="/" className="wordmark"><span aria-hidden className="maker-mark">C</span> CrewLanding</Link>
        <p className="folio-kicker mt-9">Agency workspace</p><h1 className="entry-title">Your client sites, in one place.</h1>
        <p className="mt-4 max-w-sm leading-relaxed text-muted-foreground">Manage a business site, set the prices behind its estimates and see which customers still need a call.</p>
      </section>
      <Suspense fallback={<PageSkeleton />}><MaybeRedirect /><SignInForms /></Suspense>
    </div>
  </main>;
}
async function MaybeRedirect() { if (await getSession()) redirect("/dashboard"); return null; }
