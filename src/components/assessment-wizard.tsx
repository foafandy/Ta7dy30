"use client";

import { useRef, useState } from "react";
import { saveAssessmentAction } from "@/app/actions/assessment";

type Option = { value: string; label: string };
type Props = {
  locale: "ar" | "en";
  labels: Record<string, string>;
  goals: Option[];
  experiences: Option[];
  activities: Option[];
  equipment: Option[];
  weekdays: Option[];
  initial: {
    fullName: string;
    phone: string;
    age: string;
    gender: string;
    height: string;
    weight: string;
    targetWeight: string;
    goal: string;
    experience: string;
    activity: string;
    foodPrefs: string;
    allergies: string;
    equipment: string[];
    trainingDays: string[];
  };
};

export function AssessmentWizard({
  locale,
  labels,
  goals,
  experiences,
  activities,
  equipment,
  weekdays,
  initial,
}: Props) {
  const [step, setStep] = useState(0);
  const [age, setAge] = useState(Number(initial.age) || 25);
  const [height, setHeight] = useState(Number(initial.height) || 170);
  const [weight, setWeight] = useState(Number(initial.weight) || 70);
  const [targetWeight, setTargetWeight] = useState(Number(initial.targetWeight) || 70);
  const formRef = useRef<HTMLFormElement>(null);
  const steps = [
    labels.basics,
    labels.body,
    labels.goal,
    labels.training,
    labels.nutrition,
    labels.photos,
    labels.review,
  ];
  const total = steps.length;

  const validateAndNext = () => {
    const form = formRef.current;
    if (!form) return;
    const panels = form.querySelectorAll<HTMLElement>("[data-panel]");
    const current = panels[step];
    if (!current) return;
    const fields = current.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      "input, select, textarea"
    );
    for (const field of Array.from(fields)) {
      if (!field.checkValidity()) {
        field.reportValidity();
        return;
      }
    }
    setStep((s) => Math.min(total - 1, s + 1));
  };

  return (
    <form ref={formRef} action={saveAssessmentAction} className="space-y-5">
      <div className="scroll-x flex items-center gap-1.5 overflow-x-auto pb-1">
        {steps.map((label, index) => (
          <button
            key={label}
            type="button"
            onClick={() => index < step && setStep(index)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
              index === step
                ? "border-mint/40 bg-mint/12 text-mint"
                : index < step
                  ? "border-mint/20 text-mint/70"
                  : "border-line text-muted"
            }`}
          >
            <span className="tabular-nums">{index + 1}</span>
            {label}
          </button>
        ))}
      </div>

      <div className="card">
        {/* Step 1 — basics */}
        <div data-panel hidden={step !== 0} className="space-y-5">
          <div className="rounded-2xl border border-mint/20 bg-gradient-to-br from-mint/[0.12] to-transparent p-4 sm:p-6">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-mint">{locale === "ar" ? "ملفك الرياضي" : "YOUR FITNESS PROFILE"}</p>
            <h2 className="mt-1 text-xl font-extrabold text-[var(--color-sand)]">{labels.basics}</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">{locale === "ar" ? "أدخل عمرك واختر الجنس لحساب خطة مناسبة لك." : "Set your age and gender to personalize your plan."}</p>
          </div>
          <fieldset>
            <legend className="label">{labels.gender}</legend>
            <div className="grid grid-cols-2 gap-3">
              {(["male", "female"] as const).map((gender) => (
                <label key={gender} className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-line bg-ink/40 p-4 text-sm transition hover:border-mint/40 has-[:checked]:border-mint/50 has-[:checked]:bg-mint/10 has-[:checked]:text-mint">
                  <input className="sr-only" type="radio" name="gender" value={gender} defaultChecked={(initial.gender || "male") === gender} required />
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    {gender === "male" ? <><circle cx="10" cy="14" r="5"/><path d="m14 10 6-6m-5 0h5v5"/></> : <><circle cx="12" cy="8" r="5"/><path d="M12 13v8m-4-4h8"/></>}
                  </svg>
                  {gender === "male" ? labels.male : labels.female}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        {/* Step 2 — body */}
        <div data-panel hidden={step !== 1} className="space-y-4">
          <h2 className="h3">{labels.body}</h2>
          <div className="space-y-5">
            <label className="block">
              <span className="label">{labels.age}</span>
              <div className="mt-2 flex items-center gap-3 rounded-2xl border border-line bg-ink/40 p-3 sm:p-4">
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-mint/10 text-mint" aria-hidden="true">
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="3.5"/><path d="M5 20c.5-3.5 3-5.5 7-5.5s6.5 2 7 5.5"/></svg>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex items-center justify-between"><span className="text-xs text-muted">{locale === "ar" ? "العمر" : "Age"}</span><b className="text-lg text-mint">{age} <small className="text-[10px] font-medium text-muted">{locale === "ar" ? "سنة" : "yrs"}</small></b></div>
                  <input className="w-full accent-[#0f9d63]" name="age" type="range" min={14} max={90} value={age} onChange={(e) => setAge(Number(e.target.value))} required dir="ltr" />
                  <div className="flex justify-between text-[9px] text-muted" dir="ltr"><span>14</span><span>90</span></div>
                </div>
              </div>
            </label>
            <label className="block">
              <span className="label">{labels.height}: <b className="text-mint">{height} cm</b></span>
              <input
                className="w-full accent-[#0f9d63]"
                name="height"
                type="range"
                step="1"
                min={120}
                max={230}
                value={height}
                onChange={(e) => setHeight(Number(e.target.value))}
                required
                dir="ltr"
              />
            </label>
            <label className="block">
              <span className="label">{labels.currentWeight}: <b className="text-mint">{weight} kg</b></span>
              <input
                className="w-full accent-[#0f9d63]"
                name="currentWeight"
                type="range"
                step="0.5"
                min={35}
                max={300}
                value={weight}
                onChange={(e) => setWeight(Number(e.target.value))}
                required
                dir="ltr"
              />
            </label>
            <label className="block">
              <span className="label">{labels.targetWeight}: <b className="text-mint">{targetWeight} kg</b></span>
              <input
                className="w-full accent-[#0f9d63]"
                name="targetWeight"
                type="range"
                step="0.5"
                min={35}
                max={300}
                value={targetWeight}
                onChange={(e) => setTargetWeight(Number(e.target.value))}
                dir="ltr"
              />
            </label>
          </div>
          <p className="text-[11px] leading-relaxed text-muted">{labels.weightNote}</p>
        </div>

        {/* Step 3 — goal */}
        <div data-panel hidden={step !== 2} className="space-y-5">
          <div>
            <h2 className="h3">{labels.goal}</h2>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {goals.map((option) => (
                <label
                  key={option.value}
                  className="flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-ink/40 px-4 py-3 text-sm transition hover:border-mint/40 has-[:checked]:border-mint/50 has-[:checked]:bg-mint/8"
                >
                  <input
                    type="radio"
                    name="goal"
                    value={option.value}
                    defaultChecked={initial.goal === option.value}
                    required
                    className="accent-[#0f7c4b]"
                  />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <span className="label">{labels.experience}</span>
            <div className="grid grid-cols-3 gap-2">
              {experiences.map((option) => (
                <label
                  key={option.value}
                  className="cursor-pointer rounded-xl border border-line bg-ink/40 px-3 py-2.5 text-center text-xs transition hover:border-mint/40 has-[:checked]:border-mint/50 has-[:checked]:bg-mint/8 has-[:checked]:text-mint"
                >
                  <input
                    type="radio"
                    name="experience"
                    value={option.value}
                    defaultChecked={initial.experience === option.value}
                    required
                    className="sr-only"
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </div>
          <div>
            <span className="label">{labels.activity}</span>
            <select className="input" name="activity" defaultValue={initial.activity || "light"} required>
              {activities.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Step 4 — training */}
        <div data-panel hidden={step !== 3} className="space-y-5">
          <div>
            <h2 className="h3">{labels.equipment}</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {equipment.map((option) => (
                <label
                  key={option.value}
                  className="cursor-pointer rounded-full border border-line px-3.5 py-2 text-xs transition hover:border-mint/40 has-[:checked]:border-mint/50 has-[:checked]:bg-mint/10 has-[:checked]:text-mint"
                >
                  <input
                    type="radio"
                    name="equipment"
                    value={option.value}
                    defaultChecked={initial.equipment.includes(option.value) || (!initial.equipment.length && option.value === "bodyweight")}
                    className="sr-only"
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </div>
          <div>
            <span className="label">{labels.trainingDays}</span>
            <div className="flex flex-wrap gap-2">
              {weekdays.map((option) => (
                <label
                  key={option.value}
                  className="cursor-pointer rounded-full border border-line px-3 py-1.5 text-xs transition hover:border-mint/40 has-[:checked]:border-mint/50 has-[:checked]:bg-mint/10 has-[:checked]:text-mint"
                >
                  <input
                    type="checkbox"
                    name="trainingDays"
                    value={option.value}
                    defaultChecked={initial.trainingDays.includes(option.value)}
                    className="sr-only"
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Step 5 — nutrition */}
        <div data-panel hidden={step !== 4} className="space-y-4">
          <h2 className="h3">{labels.nutrition}</h2>
          <label className="block">
            <span className="label">{labels.foodPrefs}</span>
            <textarea
              className="input min-h-24"
              name="foodPrefs"
              defaultValue={initial.foodPrefs}
              placeholder={labels.foodPrefsHint}
            />
          </label>
          <label className="block">
            <span className="label">{labels.allergies}</span>
            <textarea
              className="input min-h-24"
              name="allergies"
              defaultValue={initial.allergies}
              placeholder={labels.allergiesHint}
            />
          </label>
        </div>

        {/* Step 6 — photos */}
        <div data-panel hidden={step !== 5} className="space-y-4">
          <h2 className="h3">{labels.photos}</h2>
          <p className="text-xs leading-relaxed text-muted">{labels.photosNote}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { name: "frontPhoto", label: labels.front },
              { name: "sidePhoto", label: labels.side },
              { name: "backPhoto", label: labels.back },
            ].map((photo) => (
              <label
                key={photo.name}
                className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-line bg-ink/40 px-3 py-6 text-center transition hover:border-mint/40"
              >
                <span className="text-xs font-semibold text-sand">{photo.label}</span>
                <span className="text-[10px] text-muted">JPG · PNG · WEBP</span>
                <input type="file" name={photo.name} accept="image/*" className="mt-1 w-full text-[10px]" />
              </label>
            ))}
          </div>
        </div>

        {/* Step 7 — review */}
        <div data-panel hidden={step !== 6} className="space-y-3">
          <h2 className="h3">{labels.review}</h2>
          <p className="text-sm leading-relaxed text-muted">{labels.reviewNote}</p>
          <div className="rounded-xl border border-mint/25 bg-mint/[0.06] px-4 py-3 text-xs leading-relaxed text-mint/90">
            {labels.consent}
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between gap-3 border-t border-line pt-4">
          <button
            type="button"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="btn-ghost btn-sm"
            disabled={step === 0}
          >
            {labels.backBtn}
          </button>
          <span className="text-[10px] uppercase tracking-[0.14em] text-muted">
            {labels.step.replace("{n}", String(step + 1)).replace("{total}", String(total))}
          </span>
          {step < total - 1 ? (
            <button type="button" onClick={validateAndNext} className="btn-primary btn-sm">
              {labels.next}
            </button>
          ) : (
            <button type="submit" className="btn-primary">
              {labels.finish}
            </button>
          )}
        </div>
      </div>
      <input type="hidden" name="locale" value={locale} />
    </form>
  );
}
