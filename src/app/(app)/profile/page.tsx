import Link from "next/link";
import { get } from "@/lib/db";
import { requireClient } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick, refundStateKey } from "@/lib/i18n";
import { getLatestEnrollment } from "@/lib/plans";
import { logoutAction } from "@/app/actions/auth";
import {
  changePasswordAction,
  deleteAccountAction,
  updateProfileAction,
} from "@/app/actions/client";
import { Field, Notice, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; e?: string }>;
}) {
  const user = await requireClient();
  const locale = await getLocale();
  const t = makeT(locale);
  const { msg, e } = await searchParams;

  const profile = get<{
    full_name: string;
    phone: string | null;
    age: number | null;
    gender: string | null;
    height_cm: number | null;
    current_weight_kg: number | null;
    target_weight_kg: number | null;
    fitness_goal: string | null;
    experience: string | null;
    activity_level: string | null;
    equipment: string | null;
    training_days: string | null;
    food_preferences: string | null;
    allergies: string | null;
  }>(`SELECT * FROM user_profiles WHERE user_id = ?`, user.id);
  const enrollment = getLatestEnrollment(user.id);
  const challenge = enrollment
    ? get<{ title_en: string; title_ar: string }>(
        `SELECT title_en, title_ar FROM challenges WHERE id = ?`,
        enrollment.challenge_id
      )
    : undefined;
  const level = enrollment
    ? get<{ name_en: string; name_ar: string }>(
        `SELECT name_en, name_ar FROM fitness_levels WHERE id = ?`,
        enrollment.level_id
      )
    : undefined;

  const equipmentOptions =
    locale === "ar"
      ? [
          ["bodyweight", "وزن الجسم فقط"],
          ["dumbbells", "دمبل"],
          ["barbell", "بار وأثقال"],
          ["bands", "أشرطة مقاومة"],
          ["machines", "أجهزة صالة"],
          ["cardio", "أجهزة كارديو"],
          ["full_gym", "صالة كاملة"],
        ]
      : [
          ["bodyweight", "Bodyweight only"],
          ["dumbbells", "Dumbbells"],
          ["barbell", "Barbell & plates"],
          ["bands", "Resistance bands"],
          ["machines", "Gym machines"],
          ["cardio", "Cardio equipment"],
          ["full_gym", "Full gym"],
        ];
  const weekdays =
    locale === "ar"
      ? [
          ["sat", "السبت"],
          ["sun", "الأحد"],
          ["mon", "الاثنين"],
          ["tue", "الثلاثاء"],
          ["wed", "الأربعاء"],
          ["thu", "الخميس"],
          ["fri", "الجمعة"],
        ]
      : [
          ["sat", "Sat"],
          ["sun", "Sun"],
          ["mon", "Mon"],
          ["tue", "Tue"],
          ["wed", "Wed"],
          ["thu", "Thu"],
          ["fri", "Fri"],
        ];
  const selectedEquipment = (profile?.equipment ?? "").split(",").filter(Boolean);
  const selectedDays = (profile?.training_days ?? "").split(",").filter(Boolean);

  const errorMap: Record<string, string> = {
    wrong_password: t("profile.wrongPassword"),
    weak: t("auth.weakPassword"),
    confirm_delete: t("profile.deleteConfirm"),
    height: t("ob.height"),
    weight: t("common.weight"),
    name: t("common.name"),
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader
        eyebrow={t("app.name")}
        title={t("profile.title")}
        sub={user.email}
        action={
          <form action={logoutAction}>
            <button type="submit" className="btn-ghost btn-sm">
              {t("common.signOut")}
            </button>
          </form>
        }
      />

      {msg ? (
        <Notice tone="good">
          {msg === "saved"
            ? t("profile.updated")
            : msg === "password_changed"
              ? t("common.saved")
              : t("common.saved")}
        </Notice>
      ) : null}
      {e ? <Notice tone="danger">{errorMap[e] ?? t("common.error")}</Notice> : null}

      {enrollment ? (
        <div className="card flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-[0.16em] text-muted">{t("common.level")}</p>
            <p className="mt-1 font-bold text-[var(--color-sand)]">
              {pick(locale, level?.name_en, level?.name_ar)} ·{" "}
              {pick(locale, challenge?.title_en, challenge?.title_ar)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge
              status={enrollment.refund_state === "not_eligible" ? "Rejected" : "Approved"}
              label={t(refundStateKey(enrollment.refund_state))}
            />
            <Link href="/results" className="btn-ghost btn-sm">
              {t("results.title")}
            </Link>
          </div>
        </div>
      ) : null}

      <section className="card">
        <h2 className="h2">{t("profile.body")}</h2>
        <form action={updateProfileAction} className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("common.name")}>
              <input className="input" name="fullName" defaultValue={profile?.full_name ?? ""} required />
            </Field>
            <Field label={t("common.phone")}>
              <input className="input" name="phone" defaultValue={profile?.phone ?? ""} dir="ltr" />
            </Field>
            <Field label={t("common.age")}>
              <input className="input" name="age" type="number" min={14} max={90} defaultValue={profile?.age ?? ""} dir="ltr" />
            </Field>
            <Field label={t("common.gender")}>
              <select className="input" name="gender" defaultValue={profile?.gender ?? "male"}>
                <option value="male">{t("common.male")}</option>
                <option value="female">{t("common.female")}</option>
                <option value="other">{t("common.other")}</option>
              </select>
            </Field>
            <Field label={t("ob.height")}>
              <input className="input" name="height" type="number" step="0.5" min={120} max={230} defaultValue={profile?.height_cm ?? ""} required dir="ltr" />
            </Field>
            <Field label={t("ob.currentWeight")}>
              <input className="input" name="currentWeight" type="number" step="0.1" min={35} max={300} defaultValue={profile?.current_weight_kg ?? ""} required dir="ltr" />
            </Field>
            <Field label={t("ob.targetWeight")}>
              <input className="input" name="targetWeight" type="number" step="0.1" min={35} max={300} defaultValue={profile?.target_weight_kg ?? ""} dir="ltr" />
            </Field>
            <Field label={t("ob.activity")}>
              <select className="input" name="activity" defaultValue={profile?.activity_level ?? "light"}>
                {["sedentary", "light", "moderate", "high", "very_high"].map((value) => (
                  <option key={value} value={value}>
                    {t(`ob.act.${value}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("ob.goal")}>
              <select className="input" name="goal" defaultValue={profile?.fitness_goal ?? "fat_loss"}>
                {["fat_loss", "muscle_gain", "recomposition", "general_fitness"].map((value) => (
                  <option key={value} value={value}>
                    {t(`ob.goal.${value}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("ob.training")}>
              <select className="input" name="experience" defaultValue={profile?.experience ?? "beginner"}>
                {["beginner", "intermediate", "advanced"].map((value) => (
                  <option key={value} value={value}>
                    {t(`ob.exp.${value}`)}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div>
            <span className="label">{t("ob.equipment")}</span>
            <div className="flex flex-wrap gap-2">
              {equipmentOptions.map(([value, label]) => (
                <label
                  key={value}
                  className="cursor-pointer rounded-full border border-line px-3 py-1.5 text-[11px] transition hover:border-mint/40 has-[:checked]:border-mint/50 has-[:checked]:bg-mint/10 has-[:checked]:text-mint"
                >
                  <input
                    type="checkbox"
                    name="equipment"
                    value={value}
                    defaultChecked={selectedEquipment.includes(value)}
                    className="sr-only"
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <div>
            <span className="label">{t("ob.trainingDays")}</span>
            <div className="flex flex-wrap gap-2">
              {weekdays.map(([value, label]) => (
                <label
                  key={value}
                  className="cursor-pointer rounded-full border border-line px-3 py-1.5 text-[11px] transition hover:border-mint/40 has-[:checked]:border-mint/50 has-[:checked]:bg-mint/10 has-[:checked]:text-mint"
                >
                  <input
                    type="checkbox"
                    name="trainingDays"
                    value={value}
                    defaultChecked={selectedDays.includes(value)}
                    className="sr-only"
                  />
                  {label}
                </label>
              ))}
            </div>
          </div>

          <Field label={t("ob.foodPrefs")}>
            <textarea className="input min-h-20" name="foodPrefs" defaultValue={profile?.food_preferences ?? ""} />
          </Field>
          <Field label={t("ob.allergies")}>
            <textarea className="input min-h-20" name="allergies" defaultValue={profile?.allergies ?? ""} />
          </Field>

          <button type="submit" className="btn-primary">
            {t("common.saveChanges")}
          </button>
        </form>
      </section>

      <section className="card">
        <h2 className="h2">{t("profile.password")}</h2>
        <form action={changePasswordAction} className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label={t("profile.currentPassword")}>
            <input className="input" type="password" name="currentPassword" required autoComplete="current-password" />
          </Field>
          <Field label={t("profile.newPassword")}>
            <input className="input" type="password" name="newPassword" required minLength={8} autoComplete="new-password" />
          </Field>
          <button type="submit" className="btn-primary btn-sm">
            {t("common.save")}
          </button>
        </form>
      </section>

      <section className="card border-danger/25">
        <h2 className="h2 text-danger">{t("profile.danger")}</h2>
        <p className="mt-1 text-xs leading-relaxed text-muted">{t("profile.deleteNote")}</p>
        <form action={deleteAccountAction} className="mt-3 flex flex-wrap items-end gap-2">
          <div className="min-w-[200px] flex-1">
            <Field label={t("profile.deleteConfirm")}>
              <input className="input" name="confirm" required placeholder="DELETE" dir="ltr" />
            </Field>
          </div>
          <button type="submit" className="btn-danger">
            {t("profile.delete")}
          </button>
        </form>
      </section>
    </div>
  );
}
