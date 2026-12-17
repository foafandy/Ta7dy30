import "server-only";

export type FoodItemEstimate = {
  name: string;
  grams: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
};

export type FoodVisionResult = {
  items: FoodItemEstimate[];
  confidence: number;
  notes: string;
  provider: string;
  raw: string;
};

export type WorkoutVisionResult = {
  exercise: string;
  confidence: number;
  quality: number | null;
  notes: string;
  provider: string;
  raw: string;
};

export type VisionInput = {
  imageBase64: string;
  mime: string;
  context: string;
};

export type PlannedFoodItem = {
  name: string;
  grams: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
};

/** Structured verification payload returned by the vision model. */
export type FoodVerificationEstimate = {
  detectedFoods: FoodItemEstimate[];
  unknownFoods: string[];
  estimatedCalories: number | null;
  estimatedProtein: number | null;
  estimatedCarbs: number | null;
  estimatedFats: number | null;
  modelPlanMatchScore: number | null;
  confidence: number;
  missingItems: string[];
  additionalItems: string[];
  userConfirmationRequired: boolean;
  unclear: boolean;
  notes: string;
  provider: string;
  model: string;
  raw: string;
};

export interface VisionProvider {
  name: string;
  model: string;
  analyzeFood(input: VisionInput): Promise<FoodVisionResult>;
  analyzeWorkout(input: VisionInput): Promise<WorkoutVisionResult>;
  verifyFood(
    input: VisionInput & { planned: PlannedFoodItem[] }
  ): Promise<FoodVerificationEstimate>;
}

function num(value: unknown, fallback = 0) {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : fallback;
}

function extractJson(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/```json/gi, "").replace(/```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

class OpenAICompatibleProvider implements VisionProvider {
  name: string;
  model: string;
  private baseUrl: string;
  private apiKey: string;

  constructor() {
    this.name = process.env.AI_PROVIDER || "openai";
    this.baseUrl = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
    this.model = process.env.AI_VISION_MODEL || "gpt-4o-mini";
    this.apiKey = process.env.OPENAI_API_KEY || "";
  }

  private async post(body: Record<string, unknown>) {
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      const error = new Error(`AI request failed (${res.status}): ${text.slice(0, 300)}`) as Error & {
        status?: number;
      };
      error.status = res.status;
      throw error;
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content ?? "";
  }

  private async call(system: string, input: VisionInput, maxTokens = 900) {
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: maxTokens,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: [
              { type: "text", text: input.context },
              {
                type: "image_url",
                image_url: { url: `data:${input.mime};base64,${input.imageBase64}` },
              },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`AI request failed (${res.status}): ${text.slice(0, 300)}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content ?? "";
  }

  async analyzeFood(input: VisionInput): Promise<FoodVisionResult> {
    const system = `You are a nutrition estimation assistant. Analyze the meal photo and estimate visible food items.
Return ONLY JSON: {"items":[{"name":string,"grams":number,"calories":number,"protein":number,"carbs":number,"fat":number}],"confidence":number,"notes":string}
Rules:
- grams are estimates of the visible portion; calories/protein/carbs/fat are estimates for that portion.
- confidence is 0-100 reflecting photo clarity and recognition certainty.
- If the photo is unclear or not food, return {"items":[],"confidence":0,"notes":"unclear"}.
- Never claim laboratory precision.`;
    const text = await this.call(system, input);
    const json = extractJson(text) ?? {};
    const rawItems = Array.isArray(json.items) ? (json.items as Array<Record<string, unknown>>) : [];
    const items: FoodItemEstimate[] = rawItems
      .filter((i) => typeof i.name === "string" && String(i.name).trim().length > 0)
      .slice(0, 15)
      .map((i) => ({
        name: String(i.name).slice(0, 80),
        grams: Math.max(1, Math.round(num(i.grams, 100))),
        calories: Math.max(0, Math.round(num(i.calories))),
        protein: Math.max(0, Math.round(num(i.protein))),
        carbs: Math.max(0, Math.round(num(i.carbs))),
        fat: Math.max(0, Math.round(num(i.fat))),
      }));
    return {
      items,
      confidence: Math.max(0, Math.min(100, Math.round(num(json.confidence, items.length ? 55 : 0)))),
      notes: typeof json.notes === "string" ? json.notes.slice(0, 300) : "",
      provider: this.name,
      raw: text.slice(0, 4000),
    };
  }

  private async callStructured(
    system: string,
    input: VisionInput,
    schema: Record<string, unknown>,
    schemaName: string,
    maxTokens: number
  ) {
    const body: Record<string, unknown> = {
      model: this.model,
      max_tokens: maxTokens,
      temperature: 0.1,
      messages: [
        { role: "system", content: system },
        {
          role: "user",
          content: [
            { type: "text", text: input.context },
            {
              type: "image_url",
              image_url: { url: `data:${input.mime};base64,${input.imageBase64}`, detail: "high" },
            },
          ],
        },
      ],
    };
    try {
      return await this.post({
        ...body,
        response_format: {
          type: "json_schema",
          json_schema: { name: schemaName, strict: true, schema },
        },
      });
    } catch (error) {
      const status = (error as { status?: number }).status;
      // OpenAI-compatible endpoints often only implement json_object mode.
      if (status === 400 || status === 404 || status === 422) {
        return await this.post({ ...body, response_format: { type: "json_object" } });
      }
      throw error;
    }
  }

  async verifyFood(
    input: VisionInput & { planned: PlannedFoodItem[] }
  ): Promise<FoodVerificationEstimate> {
    const schema = {
      type: "object",
      additionalProperties: false,
      required: [
        "detected_foods",
        "estimated_quantities",
        "estimated_calories",
        "estimated_protein",
        "estimated_carbs",
        "estimated_fats",
        "plan_match_score",
        "confidence_level",
        "missing_items",
        "additional_items",
        "user_confirmation_required",
        "verification_status",
        "unclear",
        "notes",
      ],
      properties: {
        detected_foods: {
          type: "array",
          maxItems: 15,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["name", "grams", "calories", "protein", "carbs", "fat"],
            properties: {
              name: { type: "string" },
              grams: { type: "number" },
              calories: { type: "number" },
              protein: { type: "number" },
              carbs: { type: "number" },
              fat: { type: "number" },
            },
          },
        },
        estimated_quantities: {
          type: "array",
          maxItems: 15,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["name", "grams", "portion"],
            properties: {
              name: { type: "string" },
              grams: { type: "number" },
              portion: { type: "string" },
            },
          },
        },
        estimated_calories: { type: "number" },
        estimated_protein: { type: "number" },
        estimated_carbs: { type: "number" },
        estimated_fats: { type: "number" },
        plan_match_score: { type: "number" },
        confidence_level: { type: "number" },
        missing_items: { type: "array", maxItems: 15, items: { type: "string" } },
        additional_items: { type: "array", maxItems: 15, items: { type: "string" } },
        user_confirmation_required: { type: "boolean" },
        verification_status: { type: "string" },
        unclear: { type: "boolean" },
        notes: { type: "string" },
      },
    };
    const plannedText = input.planned
      .map(
        (p) =>
          `- ${p.name}: ${p.grams}g / ${p.calories}kcal / P${p.protein}g C${p.carbs}g F${p.fat}g`
      )
      .join("\n");
    const system = `You are a nutrition verification assistant. Compare the photographed meal with the planned meal.
Return ONLY the JSON object defined by the response schema.
Rules:
- Report only foods that are actually visible. Never invent items, side dishes or quantities you cannot see.
- If a food cannot be identified, put the label "unknown" in detected_foods.name and explain it in notes; do not guess a specific food.
- grams are honest visual estimates of the visible portion; macros must agree with the grams you report.
- plan_match_score (0-100) is your own advisory estimate of how well the photo matches the planned meal.
- confidence_level (0-100) reflects photo clarity, lighting, angle and recognition certainty.
- missing_items are planned items that are not visible; additional_items are visible foods that are not in the plan.
- If there is no food in the photo, return empty arrays, unclear=true, confidence_level=0 and user_confirmation_required=true.
- Never claim laboratory precision; this is an estimate that a human may review.`;
    const context = `${input.context}\n\nPlanned meal items:\n${plannedText || "(none)"}`;
    const text = await this.callStructured(system, { ...input, context }, schema, "meal_verification", 1100);
    const json = (extractJson(text) ?? {}) as Record<string, unknown>;
    const rawFoods = Array.isArray(json.detected_foods)
      ? (json.detected_foods as Array<Record<string, unknown>>)
      : [];
    const detectedFoods: FoodItemEstimate[] = [];
    const unknownFoods: string[] = [];
    for (const item of rawFoods.slice(0, 15)) {
      const name = typeof item.name === "string" ? item.name.trim().slice(0, 80) : "";
      if (!name) continue;
      if (name.toLowerCase() === "unknown" || name === "غير معروف") {
        unknownFoods.push(name);
        continue;
      }
      detectedFoods.push({
        name,
        grams: Math.max(1, Math.round(num(item.grams, 100))),
        calories: Math.max(0, Math.round(num(item.calories))),
        protein: Math.max(0, Math.round(num(item.protein))),
        carbs: Math.max(0, Math.round(num(item.carbs))),
        fat: Math.max(0, Math.round(num(item.fat))),
      });
    }
    const list = (value: unknown) =>
      Array.isArray(value)
        ? value
            .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
            .slice(0, 15)
            .map((v) => v.trim().slice(0, 80))
        : [];
    const maybeNumber = (value: unknown) => {
      const n = num(value, Number.NaN);
      return Number.isFinite(n) ? Math.max(0, Math.round(n)) : null;
    };
    return {
      detectedFoods,
      unknownFoods,
      estimatedCalories: maybeNumber(json.estimated_calories),
      estimatedProtein: maybeNumber(json.estimated_protein),
      estimatedCarbs: maybeNumber(json.estimated_carbs),
      estimatedFats: maybeNumber(json.estimated_fats),
      modelPlanMatchScore: maybeNumber(json.plan_match_score),
      confidence: Math.max(0, Math.min(100, Math.round(num(json.confidence_level)))),
      missingItems: list(json.missing_items),
      additionalItems: list(json.additional_items),
      userConfirmationRequired: json.user_confirmation_required !== false,
      unclear: json.unclear === true || (detectedFoods.length === 0 && num(json.confidence_level) < 20),
      notes: typeof json.notes === "string" ? json.notes.slice(0, 400) : "",
      provider: this.name,
      model: this.model,
      raw: text.slice(0, 6000),
    };
  }

  async analyzeWorkout(input: VisionInput): Promise<WorkoutVisionResult> {
    const system = `You verify fitness exercise photos. Identify the exercise being performed and judge form quality.
Return ONLY JSON: {"exercise":string,"confidence":number,"quality":number,"notes":string}
Rules:
- confidence 0-100 reflecting certainty of exercise identification.
- quality 0-100 is a coarse form estimate, null if not visible.
- If no person or no exercise is visible, return {"exercise":"unknown","confidence":0,"quality":null,"notes":"not visible"}.
- A single frame cannot prove all sets or reps.`;
    const text = await this.call(system, input, 500);
    const json = extractJson(text) ?? {};
    const q = json.quality;
    return {
      exercise:
        typeof json.exercise === "string" && json.exercise.trim()
          ? json.exercise.slice(0, 80)
          : "unknown",
      confidence: Math.max(0, Math.min(100, Math.round(num(json.confidence)))),
      quality: q === null || q === undefined ? null : Math.max(0, Math.min(100, Math.round(num(q)))),
      notes: typeof json.notes === "string" ? json.notes.slice(0, 300) : "",
      provider: this.name,
      raw: text.slice(0, 3000),
    };
  }
}

let cached: VisionProvider | null | undefined;

/** Provider is modular: add another implementation here without touching callers. */
export function getVisionProvider(): VisionProvider | null {
  if (cached !== undefined) return cached;
  const provider = (process.env.AI_PROVIDER || "openai").toLowerCase();
  if (provider === "disabled" || provider === "none") {
    cached = null;
    return cached;
  }
  if (!process.env.OPENAI_API_KEY) {
    cached = null;
    return cached;
  }
  cached = new OpenAICompatibleProvider();
  return cached;
}

export function aiStatus() {
  const provider = getVisionProvider();
  return {
    enabled: Boolean(provider),
    provider: provider?.name ?? null,
    model: process.env.AI_VISION_MODEL || null,
  };
}
