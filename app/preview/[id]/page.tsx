import { PageSkeleton } from "@/components/skeleton";
import { Suspense } from "react";
import { PreviewInner } from "./inner";

export const metadata = { title: "Draft preview", robots: { index: false } };

export default function PreviewPage(props: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<PageSkeleton label="Loading business site" />}>
      <PreviewInner {...props} />
    </Suspense>
  );
}
