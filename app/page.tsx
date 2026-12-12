import { Suspense } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  DraftingCompass,
  MapPin,
  ClipboardList,
  Layers3,
} from "lucide-react";
import { rootUrl, siteUrl } from "@/lib/hosts";
import {
  PilotPlate,
  PilotStudy,
  MobileSample,
} from "@/components/site/pilot-study";

export const metadata = {
  title: "CrewLanding — The landscape field pilot",
  description:
    "Explore the Brazos Valley landscaping pilot: turn a yard photo into a design concept, a priced estimate and a crew callback.",
};
const steps = [
  {
    icon: Camera,
    title: "Capture the yard",
    body: "Send a photo and a few words about the job. No account, measuring tape or site visit needed.",
  },
  {
    icon: DraftingCompass,
    title: "Picture the plan",
    body: "See an illustrative landscape concept next to the original yard, before the crew breaks ground.",
  },
  {
    icon: ClipboardList,
    title: "Price the work",
    body: "Review a first estimate built from the crew’s rates and material costs. The owner confirms it on site.",
  },
];
export default function Presentation() {
  const yard = siteUrl("brazos-valley");
  return (
    <div className="fieldbook">
      <a className="skip-link" href="#proposal">
        Skip to proposal
      </a>
      <header className="field-nav">
        <div className="field-wrap">
          <a className="field-brand" href="#proposal">
            <Layers3 aria-hidden />
            CrewLanding
          </a>
          <nav aria-label="Primary">
            <a href="#how-it-works">How it works</a>
            <a href="#pilot">The pilot</a>
            <a href={yard}>
              Brazos Valley <ArrowUpRight size={14} />
            </a>
          </nav>
        </div>
      </header>
      <main id="proposal" tabIndex={-1}>
        <section className="field-cover">
          <div className="field-wrap field-grid">
            <div className="cover-copy">
              <p className="field-label">
                <span className="field-dot" />
                FIELD PILOT <span aria-hidden>/</span> GODLEY, TEXAS
              </p>
              <h1>
                From yard photo
                <br />
                to <em>first estimate.</em>
              </h1>
              <p className="field-lede">
                A working field pilot for landscaping crews. Turn a homeowner’s
                yard photo into a design concept, an itemized estimate, and a
                clear next step.
              </p>
              <div className="field-actions">
                <a className="field-button" href={yard}>
                  Explore the pilot <ArrowUpRight size={18} />
                </a>
                <a className="field-link" href="/sample-estimate">
                  See a sample estimate <ArrowRight size={17} />
                </a>
              </div>
            </div>
            <PilotPlate yard={yard} />
          </div>
        </section>
        <section id="how-it-works" className="field-wrap field-section">
          <p className="field-label">
            <span className="field-stroke" /> THE WORKFLOW
          </p>
          <div className="field-section-title">
            <h2>
              Less desk time. <em>More field time.</em>
            </h2>
            <a className="field-link" href={yard + "#eve"}>
              Start designing with Eve <ArrowUpRight size={16} />
            </a>
          </div>
          <ol className="process-cards">
            {steps.map(({ icon: Icon, title, body }, i) => (
              <li key={title}>
                <div className="process-top">
                  <Icon size={25} strokeWidth={1.5} />
                  <span>STEP 0{i + 1}</span>
                </div>
                <h3>{title}</h3>
                <p>{body}</p>
              </li>
            ))}
          </ol>
        </section>
        <section id="examples" className="field-wash">
          <div className="field-wrap field-study">
            <div>
              <p className="field-label">
                <MapPin size={15} /> BRAZOS VALLEY LANDSCAPING
              </p>
              <h2>
                One yard.
                <br />
                <em>Two possibilities.</em>
              </h2>
              <p className="field-text">
                Slide between the original photo and a design study. Then visit
                the pilot business to explore planting ideas or start a brief of
                your own.
              </p>
              <a className="field-button dark" href={yard}>
                Visit the landscaping demo <ArrowUpRight size={17} />
              </a>
              <Suspense>
                <MobileSample url={rootUrl("/sample-estimate")} />
              </Suspense>
            </div>
            <PilotStudy />
          </div>
        </section>
        <section id="pilot" className="field-wrap field-section">
          <p className="field-label">
            <span className="field-stroke" /> THE ROLLOUT
          </p>
          <h2>
            One crew. One service. <em>Thirty days.</em>
          </h2>
          <ol className="rollout">
            {[
              [
                "Shadow",
                "Keep the existing form. Compare sample estimates against completed site visits.",
              ],
              [
                "Pilot",
                "Open one service to homeowners. The crew measures the yard and confirms the scope.",
              ],
              [
                "Expand",
                "Review estimate times, saved leads and callbacks before moving the rest of the site.",
              ],
            ].map(([title, body], i) => (
              <li key={title}>
                <span>0{i + 1}</span>
                <h3>{title}</h3>
                <p>{body}</p>
              </li>
            ))}
          </ol>
          <p className="field-note">
            Pilot targets, not measured results: a first estimate in five
            minutes, every lead saved for the business, and a callback within an
            hour. This demo uses fictional businesses and does not send real
            email.
          </p>
          <details className="field-notes">
            <summary>Technical notes & safeguards</summary>
            <p>
              Requests are saved before the estimate runs, so a slow model
              never loses a lead. AI proposes scope, not prices: code matches
              quantities to the owner’s cost sheet. Each business has its own
              published content, costs and leads.
            </p>
            <a
              className="field-link"
              href="https://github.com/sergiogordon/site-builder/blob/main/docs/WALKTHROUGH.md"
            >
              Architecture walkthrough <ArrowUpRight size={15} />
            </a>
          </details>
        </section>
      </main>
      <footer className="field-nav">
        <div className="field-wrap">
          <span className="field-brand">
            <Layers3 aria-hidden /> CrewLanding
          </span>
          <span>Field pilot · Godley, TX</span>
        </div>
      </footer>
    </div>
  );
}
