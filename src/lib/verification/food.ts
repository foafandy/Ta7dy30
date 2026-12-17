import "server-only";
import { compareMeal, type MatchItem } from "../ai/match";
import { getVisionProvider } from "../ai/provider";
import { getConfig } from "../adherence";
import { saveFoodResult, transitionJob } from "./jobs";
import type { AuthenticityReport } from "./authenticity";
import type { VerificationJob, VerificationStatus } from "./types";

export type FoodVerificationOutcome = {
  status: VerificationStatus;
  matchScore: number | null;
  confidence: number | null;
  provider: string;
  reason: string | null;
};

const toMatchItem = (name: string, grams: number, calories: number, protein: number, carbs: number, fat: number): MatchItem => ({
  name,
  grams,
  calories,
  protein,
  carbs,
  fat,
});

/**
 * Food verification pipeline. The AI only *estimates* what is on the plate;
 * the plan-match score stored for decisions is always recomputed here from the
 * stored numeric values, never taken from the model's own claim.
 */
export async function verifyFood(args: {
  job: VerificationJob;
  submissionId: string;
  taskTitle: string;
  planned: MatchItem[];
  image: { buffer: Buffer; mime: string };
  auth: AuthenticityReport;
}): Promise<FoodVerificationOutcome> {
  const provider = getVisionProvider();
  const suspicious = args.auth.suspicious;
  const config = getConfig();

  if (!provider) {
    const status: VerificationStatus = suspicious ? "Needs Human Review" : "Needs User Confirmation";
    saveFoodResult({
      job_id: args.job.id,
      submission_id: args.submissionId,
      provider: "none",
      model: null,
      status: "unavailable",
      detected_foods_json: null,
      estimated_quantities_json: null,
      estimated_calories: null,
      estimated_protein: null,
      estimated_carbs: null,
      estimated_fats: null,
      plan_match_score: null,
      confidence_level: null,
      missing_items_json: JSON.stringify(args.planned.map((p) => p.name_en ?? p.name ?? "")),
      additional_items_json: null,
      user_confirmation_required: 1,
      verification_status: status,
      unreadable: 0,
      notes:
        "Automated vision analysis is not configured. Enter the actual items so the deterministic matcher can score them.",
      raw_response: null,
    });
    transitionJob(args.job.id, status);
    return {
      status,
      matchScore: null,
      confidence: null,
      provider: "none",
      reason: "ai_not_configured",
    };
  }

  try {
    const estimate = await provider.verifyFood({
      imageBase64: args.image.buffer.toString("base64"),
      mime: args.image.mime,
      context: `Planned meal: ${args.taskTitle}. Verify what is actually visible in the photo.`,
      planned: args.planned.map((p) => ({
        name: p.name_en ?? p.name ?? "",
        grams: p.grams,
        calories: p.calories,
        protein: p.protein,
        carbs: p.carbs,
        fat: p.fat,
      })),
    });

    const items = estimate.detectedFoods.map((i) =>
      toMatchItem(i.name, i.grams, i.calories, i.protein, i.carbs, i.fat)
    );
    const comparison = compareMeal(args.planned, items);
    const missing = comparison.comparisons
      .filter((c) => !c.actualName)
      .map((c) => c.plannedName);
    const additional = comparison.extraItems.map((i) => i.name);
    const unreadable = estimate.unclear || items.length === 0;

    let status: VerificationStatus;
    if (unreadable) status = "Needs Human Review";
    else if (suspicious) status = "Needs Human Review";
    else if (estimate.confidence < config.minConfidence) status = "Needs Human Review";
    else status = "Needs User Confirmation";

    saveFoodResult({
      job_id: args.job.id,
      submission_id: args.submissionId,
      provider: estimate.provider,
      model: estimate.model,
      status: "completed",
      detected_foods_json: JSON.stringify(items),
      estimated_quantities_json: JSON.stringify(
        items.map((i) => ({ name: i.name, grams: i.grams }))
      ),
      estimated_calories: estimate.estimatedCalories ?? comparison.actualTotals.calories,
      estimated_protein: estimate.estimatedProtein ?? comparison.actualTotals.protein,
      estimated_carbs: estimate.estimatedCarbs ?? comparison.actualTotals.carbs,
      estimated_fats: estimate.estimatedFats ?? comparison.actualTotals.fat,
      plan_match_score: comparison.compliance,
      confidence_level: estimate.confidence,
      missing_items_json: JSON.stringify(missing),
      additional_items_json: JSON.stringify(additional),
      user_confirmation_required: 1,
      verification_status: status,
      unreadable: unreadable ? 1 : 0,
      notes: estimate.notes || null,
      raw_response: estimate.raw,
    });
    transitionJob(args.job.id, status);
    return {
      status,
      matchScore: comparison.compliance,
      confidence: estimate.confidence,
      provider: estimate.provider,
      reason: unreadable ? "unreadable" : suspicious ? "suspicious" : null,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 400) : "analysis failed";
    saveFoodResult({
      job_id: args.job.id,
      submission_id: args.submissionId,
      provider: provider.name,
      model: provider.model,
      status: "failed",
      detected_foods_json: null,
      estimated_quantities_json: null,
      estimated_calories: null,
      estimated_protein: null,
      estimated_carbs: null,
      estimated_fats: null,
      plan_match_score: null,
      confidence_level: null,
      missing_items_json: null,
      additional_items_json: null,
      user_confirmation_required: 1,
      verification_status: "Needs Human Review",
      unreadable: 0,
      notes: message,
      raw_response: null,
    });
    transitionJob(args.job.id, "Needs Human Review", { error: message });
    return {
      status: "Needs Human Review",
      matchScore: null,
      confidence: null,
      provider: provider.name,
      reason: "provider_error",
    };
  }
}
