import { NewSiteForm } from "./new-site-form";

export const metadata = { title: "New site · CrewLanding" };

export default function NewSitePage() {
  return (
    <div>
      <p className="work-label mb-2">Workspace / Business brief</p><h1 className="work-heading">New business site</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        Start with a sample brief or enter the business details below. You can edit every section before publishing.
      </p>
      <NewSiteForm />
    </div>
  );
}
