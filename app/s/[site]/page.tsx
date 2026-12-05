import { PageSkeleton } from "@/components/skeleton";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Storefront } from "@/components/site/storefront";
import { getPublishedSite } from "@/lib/site-data";

type Props = { params: Promise<{ site: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { site } = await params;
  const data = await getPublishedSite(decodeURIComponent(site));
  if (!data) return { title: "Not found" };
  return { title: data.content.seo.title, description: data.content.seo.description };
}

export default function TenantPage({ params }: Props) {
  return (
    <Suspense fallback={<PageSkeleton label="Loading business site" />}>
      <TenantSite params={params} />
    </Suspense>
  );
}

async function TenantSite({ params }: Props) {
  const { site } = await params;
  const data = await getPublishedSite(decodeURIComponent(site));
  if (!data) notFound();
  return <Storefront site={data} />;
}
