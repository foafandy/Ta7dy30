"use client";

import { useMemo, useState } from "react";
import { confirmMealAction } from "@/app/actions/client";

type Row = {
  name: string;
  grams: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
};

export function MealItemsEditor({
  initial,
  submissionId,
  taskId,
  labels,
  disabled = false,
}: {
  initial: Row[];
  submissionId: string;
  taskId: string;
  labels: {
    actual: string;
    hint: string;
    add: string;
    remove: string;
    submit: string;
    name: string;
    grams: string;
    kcal: string;
    protein: string;
    carbs: string;
    fat: string;
    note: string;
    total: string;
  };
  disabled?: boolean;
}) {
  const [rows, setRows] = useState<Row[]>(
    initial.length > 0
      ? initial.map((r) => ({ ...r, name: r.name ?? "" }))
      : [{ name: "", grams: 100, calories: 0, protein: 0, carbs: 0, fat: 0 }]
  );

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          grams: acc.grams + (Number(r.grams) || 0),
          calories: acc.calories + (Number(r.calories) || 0),
          protein: acc.protein + (Number(r.protein) || 0),
          carbs: acc.carbs + (Number(r.carbs) || 0),
          fat: acc.fat + (Number(r.fat) || 0),
        }),
        { grams: 0, calories: 0, protein: 0, carbs: 0, fat: 0 }
      ),
    [rows]
  );

  const update = (index: number, key: keyof Row, value: string) => {
    setRows((current) =>
      current.map((row, i) =>
        i === index
          ? { ...row, [key]: key === "name" ? value : Math.max(0, Number(value) || 0) }
          : row
      )
    );
  };

  return (
    <form action={confirmMealAction} className="space-y-3">
      <input type="hidden" name="submissionId" value={submissionId} />
      <input type="hidden" name="taskId" value={taskId} />
      <div>
        <p className="text-sm font-semibold text-[var(--color-sand)]">{labels.actual}</p>
        <p className="mt-1 text-[11px] leading-relaxed text-muted">{labels.hint}</p>
      </div>

      <div className="space-y-2">
        {rows.map((row, index) => (
          <div key={index} className="rounded-xl border border-line bg-ink/40 p-2.5">
            <div className="flex gap-2">
              <input
                className="input flex-1"
                name="itemName"
                value={row.name}
                onChange={(event) => update(index, "name", event.target.value)}
                placeholder={labels.name}
                aria-label={labels.name}
              />
              <button
                type="button"
                onClick={() => setRows((current) => current.filter((_, i) => i !== index))}
                className="btn-danger btn-sm shrink-0"
                aria-label={labels.remove}
                disabled={rows.length === 1 || disabled}
              >
                ×
              </button>
            </div>
            <div className="mt-2 grid grid-cols-5 gap-1.5">
              {(
                [
                  ["grams", labels.grams, "itemGrams", 1],
                  ["calories", labels.kcal, "itemCalories", 1],
                  ["protein", labels.protein, "itemProtein", 0.1],
                  ["carbs", labels.carbs, "itemCarbs", 0.1],
                  ["fat", labels.fat, "itemFat", 0.1],
                ] as const
              ).map(([key, label, name, step]) => (
                <label key={key} className="block">
                  <span className="mb-0.5 block text-[9px] uppercase tracking-wider text-muted">{label}</span>
                  <input
                    className="input px-2 py-1.5 text-xs"
                    name={name}
                    type="number"
                    min={0}
                    step={step}
                    value={row[key]}
                    onChange={(event) => update(index, key, event.target.value)}
                    dir="ltr"
                    disabled={disabled}
                  />
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>

      {!disabled ? (
        <button
          type="button"
          onClick={() =>
            setRows((current) => [
              ...current,
              { name: "", grams: 100, calories: 0, protein: 0, carbs: 0, fat: 0 },
            ])
          }
          className="btn-ghost btn-sm"
        >
          + {labels.add}
        </button>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-[var(--color-sand)]/[0.03] px-3 py-2 text-[11px] text-muted">
        <span className="font-semibold uppercase tracking-wider">{labels.total}</span>
        <span className="tabular-nums">
          {Math.round(totals.grams)}g · {Math.round(totals.calories)} {labels.kcal} · P{" "}
          {Math.round(totals.protein)}g · C {Math.round(totals.carbs)}g · F {Math.round(totals.fat)}g
        </span>
      </div>

      {!disabled ? (
        <button type="submit" className="btn-primary w-full">
          {labels.submit}
        </button>
      ) : null}
    </form>
  );
}
