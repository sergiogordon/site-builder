import { createHook, sleep } from "workflow";
import { contactedToken } from "@/lib/tokens";
import { recordStart, notifyOwnerStep, recordWaiting, recordContacted, markOverdueAndNudge, closeAsStale } from "./steps/owner";
import { scopeFromPhotos, priceFromCostSheet, sendEstimate, markEstimateFailed } from "./steps/estimate";
import { drawConcept, recordRenderFailed } from "./steps/render";

// The request has already committed the lead. This run owns the work after submission.
export async function quoteFollowUp(quoteId: string) {
  "use workflow";

  const { followUpMinutes, wantsEstimate, needsFollowUp } = await recordStart(quoteId);
  // Register before notification so even an immediate callback can resume this run.
  const contact = needsFollowUp ? createHook<{ by: string }>({ token: contactedToken(quoteId) }) : null;
  await notifyOwnerStep(quoteId);

  // The callback clock and the estimate run independently. Wait for both before exiting.
  const [outcome] = await Promise.all([
    contact ? monitorContact(quoteId, followUpMinutes, contact.then(() => "contacted" as const)) : "demo-complete",
    wantsEstimate ? instantEstimate(quoteId).catch(() => markEstimateFailed(quoteId)) : undefined,
  ]);
  return { quoteId, outcome };
}

async function monitorContact(quoteId: string, minutes: number, contacted: Promise<"contacted">) {
  const wait = (duration: number) => Promise.race([
    contacted, sleep(`${duration}m`).then(() => "timeout" as const),
  ]);
  await recordWaiting(quoteId, minutes);
  if (await wait(minutes) === "contacted") {
    await recordContacted(quoteId);
    return "contacted";
  }
  if (!await markOverdueAndNudge(quoteId)) return "contacted";
  if (await wait(minutes * 3) === "contacted") {
    await recordContacted(quoteId);
    return "contacted-late";
  }
  await closeAsStale(quoteId);
  return "stale";
}

/**
 * Photos in, estimate out. Each stage is its own step, so a retry never redoes
 * finished work: a failed rendering does not re-run (or re-bill) the vision call.
 */
async function instantEstimate(quoteId: string) {
  const scoped = await scopeFromPhotos(quoteId);
  // Price before drawing: pricing is arithmetic and takes milliseconds, so the
  // customer's page can show the range while the rendering (the slow part) is
  // still being drawn.
  await priceFromCostSheet(quoteId);
  // One rendering per photo, drawn in parallel. A rendering that fails, even
  // after its retry (an unreadable photo, a Blob write error), is recorded as
  // skipped; it never holds up the priced estimate.
  await Promise.all(scoped.renderPhotoIds.map((photoId, i) => drawConcept(quoteId, photoId, i).catch(() => recordRenderFailed(quoteId, i))));
  await sendEstimate(quoteId);
}
