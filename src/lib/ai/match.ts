export type MatchItem = {
  name_en?: string;
  name_ar?: string;
  name?: string;
  grams: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
};

const STOP = new Set([
  "grilled", "cooked", "fresh", "raw", "boiled", "baked", "with", "and", "the",
  "a", "of", "plain", "mixed", "slice", "slices", "cup", "piece", "pieces",
]);

function tokens(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z\u0600-\u06ff\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
}

function nameOf(item: MatchItem) {
  return item.name ?? item.name_en ?? "";
}

function similarity(a: string, b: string) {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) {
    return a.toLowerCase().trim() === b.toLowerCase().trim() ? 1 : 0;
  }
  let shared = 0;
  for (const t of ta) {
    if (tb.some((u) => u === t || u.includes(t) || t.includes(u))) shared += 1;
  }
  return shared / Math.max(ta.length, tb.length);
}

const totals = (items: MatchItem[]) => ({
  calories: items.reduce((s, i) => s + i.calories, 0),
  protein: items.reduce((s, i) => s + i.protein, 0),
  carbs: items.reduce((s, i) => s + i.carbs, 0),
  fat: items.reduce((s, i) => s + i.fat, 0),
});

export type ItemComparison = {
  plannedName: string;
  actualName: string | null;
  plannedGrams: number;
  actualGrams: number;
  matchScore: number;
};

/**
 * Deterministic meal comparison. Portion accuracy drives 60% of each planned
 * item's score, with a whole-meal calorie ratio making up the remaining 40%.
 * This never depends on the AI at read time: it is computed from stored values.
 */
export function compareMeal(planned: MatchItem[], actual: MatchItem[]) {
  const comparisons: ItemComparison[] = planned.map((p) => {
    let best: MatchItem | null = null;
    let bestScore = 0;
    for (const a of actual) {
      const score = similarity(nameOf(p), nameOf(a));
      if (score > bestScore) {
        best = a;
        bestScore = score;
      }
    }
    if (!best || bestScore < 0.25) {
      return {
        plannedName: nameOf(p),
        actualName: null,
        plannedGrams: p.grams,
        actualGrams: 0,
        matchScore: 0,
      };
    }
    const gramsRatio =
      Math.min(best.grams, p.grams) / Math.max(best.grams, p.grams, 1);
    const matchScore = Math.round((0.65 * gramsRatio + 0.35 * Math.min(bestScore * 1.5, 1)) * 100);
    return {
      plannedName: nameOf(p),
      actualName: nameOf(best),
      plannedGrams: p.grams,
      actualGrams: best.grams,
      matchScore,
    };
  });

  const plannedTotals = totals(planned);
  const actualTotals = totals(actual);
  const itemScore =
    planned.length > 0
      ? comparisons.reduce((s, c) => s + c.matchScore, 0) / comparisons.length / 100
      : 0;
  const calorieRatio =
    plannedTotals.calories > 0
      ? Math.min(actualTotals.calories, plannedTotals.calories) /
        Math.max(actualTotals.calories, plannedTotals.calories)
      : 0;
  const extraItems = actual.filter(
    (a) => !comparisons.some((c) => c.actualName && similarity(c.actualName, nameOf(a)) >= 0.25)
  );
  const extraPenalty = Math.min(0.12, extraItems.length * 0.04);

  const compliance = Math.max(
    0,
    Math.min(100, Math.round((0.6 * itemScore + 0.4 * calorieRatio - extraPenalty) * 1000) / 10)
  );

  return {
    comparisons,
    compliance,
    plannedTotals: roundMacros(plannedTotals),
    actualTotals: roundMacros(actualTotals),
    extraItems: extraItems.map((i) => ({ name: nameOf(i), grams: i.grams, calories: i.calories })),
  };
}

export function roundMacros(t: {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}) {
  return {
    calories: Math.round(t.calories),
    protein: Math.round(t.protein),
    carbs: Math.round(t.carbs),
    fat: Math.round(t.fat),
  };
}

export function normalizeItems(items: MatchItem[]) {
  return items.map((i) => ({ ...i }));
}

export function exerciseMatch(expected: string[], detected: string) {
  if (!detected || detected.toLowerCase() === "unknown") return 0;
  let best = 0;
  for (const name of expected) {
    best = Math.max(best, similarity(name, detected));
  }
  return Math.round(best * 100);
}
