import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick } from "@/lib/i18n";
import { mealItems } from "@/lib/submissions";
import {
  addMealAction,
  addMealItemAction,
  deleteMealAction,
  deleteMealItemAction,
  updateMealItemAction,
} from "@/app/actions/admin";
import { Field, Notice, PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

const SLOTS = ["breakfast", "lunch", "dinner", "snack"] as const;

export default async function AdminNutritionEditor({
  params,
  searchParams,
}: {
  params: Promise<{ programId: string }>;
  searchParams: Promise<{ day?: string; msg?: string }>;
}) {
  await requireAdmin();
  const locale = await getLocale();
  const t = makeT(locale);
  const { programId } = await params;
  const { day, msg } = await searchParams;

  const program = get<{ id: string; name_en: string; name_ar: string; level_code: string; level_en: string; level_ar: string; base_calories: number }>(
    `SELECT p.id, p.name_en, p.name_ar, p.base_calories, l.code AS level_code, l.name_en AS level_en, l.name_ar AS level_ar
       FROM nutrition_programs p JOIN fitness_levels l ON l.id = p.level_id WHERE p.id = ?`,
    programId
  );
  if (!program) notFound();

  const days = all<{ id: string; day_number: number; title_en: string; title_ar: string }>(
    `SELECT id, day_number, title_en, title_ar FROM nutrition_days WHERE program_id = ? ORDER BY day_number`,
    programId
  );
  const selectedNumber = Math.min(30, Math.max(1, Number(day) || 1));
  const selected = days.find((row) => row.day_number === selectedNumber) ?? days[0];
  const meals = selected
    ? all<{ id: string; slot: string; name_en: string; name_ar: string }>(
        `SELECT id, slot, name_en, name_ar FROM meals WHERE nutrition_day_id = ? ORDER BY sort_order`,
        selected.id
      )
    : [];
  const back = `/admin/programs/nutrition/${programId}?day=${selectedNumber}`;

  const totalCalories = meals.reduce((sum, meal) => {
    return (
      sum +
      mealItems(meal.id).reduce((inner, item) => inner + item.calories, 0)
    );
  }, 0);

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={`${program.level_code} · ${pick(locale, program.level_en, program.level_ar)}`}
        title={pick(locale, program.name_en, program.name_ar)}
        sub={`${t("admin.programs.nutrition")} · ${Math.round(totalCalories)} ${t("common.kcal")} / ${t("common.day")}`}
        action={
          <Link href="/admin/programs" className="btn-ghost btn-sm">
            {t("common.back")}
          </Link>
        }
      />
      {msg ? <Notice tone="good">{t("admin.programs.saved")}</Notice> : null}

      <div className="scroll-x -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {days.map((row) => (
          <Link
            key={row.id}
            href={`/admin/programs/nutrition/${programId}?day=${row.day_number}`}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-xs font-bold tabular-nums transition ${
              row.day_number === selectedNumber
                ? "border-mint/50 bg-mint/15 text-mint"
                : "border-line text-muted hover:border-mint/30"
            }`}
          >
            {row.day_number}
          </Link>
        ))}
      </div>

      {selected ? (
        <>
          <section className="space-y-2">
            {meals.map((meal) => {
              const items = mealItems(meal.id);
              const kcal = items.reduce((sum, item) => sum + item.calories, 0);
              return (
                <details key={meal.id} className="card" open={false}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[var(--color-sand)]">
                        {pick(locale, meal.name_en, meal.name_ar)}
                      </p>
                      <p className="mt-0.5 text-[10px] uppercase tracking-wider text-muted">
                        {meal.slot} · {Math.round(kcal)} {t("common.kcal")}
                      </p>
                    </div>
                    <span className="chip shrink-0">{items.length}</span>
                  </summary>

                  <div className="mt-3 space-y-2 border-t border-line pt-3">
                    {items.map((item) => (
                      <details key={item.id} className="rounded-lg border border-line bg-ink/40 px-3 py-2">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[11px]">
                          <span className="min-w-0 truncate text-sand">
                            {pick(locale, item.name_en, item.name_ar)}
                          </span>
                          <span className="shrink-0 tabular-nums text-muted">
                            {item.grams}g · {Math.round(item.calories)} kcal
                          </span>
                        </summary>
                        <form action={updateMealItemAction} className="mt-2 space-y-2 border-t border-line pt-2">
                          <input type="hidden" name="itemId" value={item.id} />
                          <input type="hidden" name="back" value={back} />
                          <div className="grid gap-2 sm:grid-cols-2">
                            <Field label={t("admin.programs.nameEn")}>
                              <input className="input" name="nameEn" defaultValue={item.name_en} dir="ltr" />
                            </Field>
                            <Field label={t("admin.programs.nameAr")}>
                              <input className="input" name="nameAr" defaultValue={item.name_ar} dir="rtl" />
                            </Field>
                          </div>
                          <div className="grid grid-cols-5 gap-1.5">
                            {[
                              ["grams", t("admin.programs.grams"), item.grams],
                              ["calories", t("admin.programs.calories"), item.calories],
                              ["protein", t("admin.programs.protein"), item.protein_g],
                              ["carbs", t("admin.programs.carbs"), item.carbs_g],
                              ["fat", t("admin.programs.fat"), item.fat_g],
                            ].map(([name, label, value]) => (
                              <Field key={String(name)} label={String(label)}>
                                <input
                                  className="input px-2 py-1.5 text-xs"
                                  name={String(name)}
                                  type="number"
                                  step="0.1"
                                  defaultValue={Number(value)}
                                  dir="ltr"
                                />
                              </Field>
                            ))}
                          </div>
                          <button type="submit" className="btn-primary btn-sm">
                            {t("common.save")}
                          </button>
                        </form>
                        <form action={deleteMealItemAction} className="mt-2">
                          <input type="hidden" name="itemId" value={item.id} />
                          <input type="hidden" name="back" value={back} />
                          <button type="submit" className="btn-danger btn-sm">
                            {t("common.delete")}
                          </button>
                        </form>
                      </details>
                    ))}

                    <details className="rounded-lg border border-mint/25 bg-mint/[0.05] px-3 py-2">
                      <summary className="cursor-pointer list-none text-[11px] font-semibold text-mint">
                        + {t("admin.programs.addItem")}
                      </summary>
                      <form action={addMealItemAction} className="mt-2 space-y-2">
                        <input type="hidden" name="mealId" value={meal.id} />
                        <input type="hidden" name="back" value={back} />
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Field label={t("admin.programs.nameEn")}>
                            <input className="input" name="nameEn" required dir="ltr" />
                          </Field>
                          <Field label={t("admin.programs.nameAr")}>
                            <input className="input" name="nameAr" required dir="rtl" />
                          </Field>
                        </div>
                        <div className="grid grid-cols-5 gap-1.5">
                          <Field label={t("admin.programs.grams")}>
                            <input className="input px-2 py-1.5 text-xs" name="grams" type="number" defaultValue={100} dir="ltr" />
                          </Field>
                          <Field label={t("admin.programs.calories")}>
                            <input className="input px-2 py-1.5 text-xs" name="calories" type="number" defaultValue={0} dir="ltr" />
                          </Field>
                          <Field label={t("admin.programs.protein")}>
                            <input className="input px-2 py-1.5 text-xs" name="protein" type="number" step="0.1" defaultValue={0} dir="ltr" />
                          </Field>
                          <Field label={t("admin.programs.carbs")}>
                            <input className="input px-2 py-1.5 text-xs" name="carbs" type="number" step="0.1" defaultValue={0} dir="ltr" />
                          </Field>
                          <Field label={t("admin.programs.fat")}>
                            <input className="input px-2 py-1.5 text-xs" name="fat" type="number" step="0.1" defaultValue={0} dir="ltr" />
                          </Field>
                        </div>
                        <button type="submit" className="btn-primary btn-sm">
                          {t("common.save")}
                        </button>
                      </form>
                    </details>

                    <form action={deleteMealAction}>
                      <input type="hidden" name="mealId" value={meal.id} />
                      <input type="hidden" name="back" value={back} />
                      <button type="submit" className="btn-danger btn-sm">
                        {t("common.delete")}
                      </button>
                    </form>
                  </div>
                </details>
              );
            })}
          </section>

          <section className="card">
            <h2 className="h2">+ {t("admin.programs.addMeal")}</h2>
            <form action={addMealAction} className="mt-3 space-y-2">
              <input type="hidden" name="dayId" value={selected.id} />
              <input type="hidden" name="dayNumber" value={selectedNumber} />
              <input type="hidden" name="back" value={back} />
              <div className="grid gap-2 sm:grid-cols-3">
                <Field label={t("admin.programs.slot")}>
                  <select className="input" name="slot">
                    {SLOTS.map((slot) => (
                      <option key={slot} value={slot}>
                        {locale === "ar"
                          ? ({ breakfast: "فطور", lunch: "غداء", dinner: "عشاء", snack: "سناك" } as Record<string, string>)[slot]
                          : slot}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t("admin.programs.nameEn")}>
                  <input className="input" name="nameEn" required dir="ltr" />
                </Field>
                <Field label={t("admin.programs.nameAr")}>
                  <input className="input" name="nameAr" required dir="rtl" />
                </Field>
              </div>
              <button type="submit" className="btn-primary btn-sm">
                {t("common.save")}
              </button>
            </form>
          </section>
        </>
      ) : null}
    </div>
  );
}
