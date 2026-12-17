import Link from "next/link";
import { notFound } from "next/navigation";
import { all, get } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick, refundStateKey, statusKey } from "@/lib/i18n";
import { computeSummary, pct } from "@/lib/adherence";
import { signedUrl } from "@/lib/storage";
import { dayIndexOf, type Enrollment } from "@/lib/plans";
import {
  activateEnrollmentAction,
  adjustPointsAction,
  closeEnrollmentAction,
  logoutEverywhereAction,
  userStatusAction,
} from "@/app/actions/admin";
import { Field, MetricBar, Money, Notice, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminUserPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; e?: string }>;
}) {
  await requireAdmin();
  const locale = await getLocale();
  const t = makeT(locale);
  const { id } = await params;
  const { msg, e } = await searchParams;

  const user = get<{
    id: string;
    email: string;
    role: string;
    status: string;
    locale: string;
    created_at: string;
    full_name: string | null;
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
  }>(
    `SELECT u.id, u.email, u.role, u.status, u.locale, u.created_at, p.full_name, p.phone, p.age,
            p.gender, p.height_cm, p.current_weight_kg, p.target_weight_kg, p.fitness_goal,
            p.experience, p.activity_level, p.equipment, p.training_days, p.food_preferences, p.allergies
       FROM users u LEFT JOIN user_profiles p ON p.user_id = u.id
      WHERE u.id = ? AND u.role = 'client'`,
    id
  );
  if (!user) notFound();

  const enrollments = all<Enrollment>(
    `SELECT * FROM challenge_enrollments WHERE user_id = ? ORDER BY created_at DESC`,
    id
  );
  const active = enrollments.find((row) => row.status === "active");
  const summary = active ? computeSummary(active.id) : null;
  const assessments = all<{
    id: string;
    weight_kg: number;
    height_cm: number;
    bmi: number;
    front_media_id: string | null;
    side_media_id: string | null;
    back_media_id: string | null;
    created_at: string;
  }>(`SELECT * FROM body_assessments WHERE user_id = ? ORDER BY created_at DESC LIMIT 4`, id);

  const submissions = all<{
    id: string;
    status: string;
    submitted_at: string;
    title_en: string;
    title_ar: string;
    day_index: number;
    kind: string;
  }>(
    `SELECT s.id, s.status, s.submitted_at, t.title_en, t.title_ar, t.day_index, t.kind
       FROM task_submissions s JOIN daily_tasks t ON t.id = s.task_id
      WHERE s.user_id = ? ORDER BY s.submitted_at DESC LIMIT 12`,
    id
  );
  const payments = all<{
    id: string;
    amount_cents: number;
    currency: string;
    status: string;
    provider: string;
    created_at: string;
    paid_at: string | null;
  }>(`SELECT * FROM payments WHERE user_id = ? ORDER BY created_at DESC`, id);
  const adjustments = all<{ id: string; points_delta: number; reason: string; created_at: string }>(
    `SELECT a.id, a.points_delta, a.reason, a.created_at FROM score_adjustments a
       JOIN challenge_enrollments e ON e.id = a.enrollment_id WHERE e.user_id = ?
      ORDER BY a.created_at DESC LIMIT 10`,
    id
  );

  const msgMap: Record<string, string> = {
    activated: t("admin.user.activate"),
    closed: t("admin.user.completedMsg"),
    adjusted: locale === "ar" ? "تم تسجيل التعديل الإداري." : "Administrative adjustment recorded.",
    saved: t("common.saved"),
    revoked: locale === "ar" ? "تم إنهاء جميع الجلسات." : "All sessions revoked.",
    failed: t("common.error"),
  };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={t("admin.user.profile")}
        title={user.full_name || user.email}
        sub={`${user.email} · ${new Date(user.created_at).toLocaleDateString(locale)}`}
        action={<StatusBadge status={user.status} label={user.status === "active" ? t("common.active") : user.status} />}
      />

      {msg ? <Notice tone="good">{msgMap[msg] ?? t("common.saved")}</Notice> : null}
      {e ? <Notice tone="danger">{t("common.error")}</Notice> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <h2 className="h2">{t("admin.user.profile")}</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
            {[
              [t("common.phone"), user.phone ?? "—"],
              [t("common.age"), user.age ?? "—"],
              [t("common.gender"), user.gender ? t(`common.${user.gender}`) : "—"],
              [t("ob.height"), user.height_cm ? `${user.height_cm} cm` : "—"],
              [t("common.weight"), user.current_weight_kg ? `${user.current_weight_kg} kg` : "—"],
              [t("ob.targetWeight"), user.target_weight_kg ? `${user.target_weight_kg} kg` : "—"],
              [t("ob.goal"), user.fitness_goal ? t(`ob.goal.${user.fitness_goal}`) : "—"],
              [t("ob.training"), user.experience ? t(`ob.exp.${user.experience}`) : "—"],
              [t("ob.activity"), user.activity_level ? t(`ob.act.${user.activity_level}`) : "—"],
              [t("ob.equipment"), user.equipment || "—"],
              [t("ob.trainingDays"), user.training_days || "—"],
              [t("ob.allergies"), user.allergies || "—"],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <dt className="text-[10px] uppercase tracking-wider text-muted">{label}</dt>
                <dd className="mt-0.5 text-sand">{String(value)}</dd>
              </div>
            ))}
          </dl>
          {user.food_preferences ? (
            <p className="mt-3 rounded-lg border border-line bg-[var(--color-sand)]/[0.03] px-3 py-2 text-[11px] text-muted">
              {t("ob.foodPrefs")}: {user.food_preferences}
            </p>
          ) : null}
        </section>

        <section className="card">
          <h2 className="h2">{t("dash.commitment")}</h2>
          {summary && active ? (
            <div className="mt-3 space-y-3">
              <div className="flex items-end justify-between">
                <p className="text-3xl font-extrabold text-[var(--color-sand)] tabular-nums">{summary.score}%</p>
                <p className="text-[11px] text-muted">
                  {t("common.dayOf", { n: Math.max(1, dayIndexOf(active)), total: active.duration_days })}
                </p>
              </div>
              <MetricBar label={t("dash.workoutCompletion")} value={pct(summary.workout)} detail={`${Math.round(summary.workout.earned)}/${Math.round(summary.workout.available)}`} />
              <MetricBar label={t("dash.nutritionCompliance")} value={pct(summary.nutrition)} detail={`${Math.round(summary.nutrition.earned)}/${Math.round(summary.nutrition.available)}`} />
              <MetricBar label={t("report.habitAdherence")} value={pct(summary.tracking)} detail={`${Math.round(summary.tracking.earned)}/${Math.round(summary.tracking.available)}`} />
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted">{t("common.noData")}</p>
          )}

          <div className="mt-4 space-y-2 border-t border-line pt-4">
            {enrollments.map((enrollment) => (
              <div key={enrollment.id} className="rounded-xl border border-line bg-ink/40 px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <StatusBadge status={enrollment.status} label={enrollment.status} />
                  <span className="text-[11px] text-muted tabular-nums">
                    {enrollment.started_at ?? "—"} → {enrollment.ends_at ?? "—"}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                  <span>{t("common.score")}: <b className="text-sand">{enrollment.final_score ?? "—"}%</b></span>
                  <span>· {t(refundStateKey(enrollment.refund_state))}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {enrollment.status === "awaiting_payment" ? (
                    <form action={activateEnrollmentAction}>
                      <input type="hidden" name="enrollmentId" value={enrollment.id} />
                      <input type="hidden" name="back" value={`/admin/users/${id}`} />
                      <button className="btn-primary btn-sm" type="submit">
                        {t("admin.user.activate")}
                      </button>
                    </form>
                  ) : null}
                  {enrollment.status === "active" ? (
                    <form action={closeEnrollmentAction}>
                      <input type="hidden" name="enrollmentId" value={enrollment.id} />
                      <input type="hidden" name="back" value={`/admin/users/${id}`} />
                      <button className="btn-ghost btn-sm" type="submit">
                        {t("admin.user.close")}
                      </button>
                    </form>
                  ) : null}
                  {enrollment.status === "completed" ? (
                    <Link href="/admin/refunds" className="btn-ghost btn-sm">
                      {t("admin.nav.refunds")}
                    </Link>
                  ) : null}
                </div>
              </div>
            ))}
            {enrollments.length === 0 ? <p className="text-xs text-muted">{t("common.noData")}</p> : null}
          </div>

          {active ? (
            <form action={adjustPointsAction} className="mt-4 space-y-2 border-t border-line pt-4">
              <input type="hidden" name="enrollmentId" value={active.id} />
              <input type="hidden" name="back" value={`/admin/users/${id}`} />
              <p className="text-xs font-semibold text-sand">{t("admin.user.adjust")}</p>
              <div className="flex gap-2">
                <input className="input w-28" name="delta" type="number" step="0.5" min={-100} max={100} required dir="ltr" placeholder="+2 / -3" />
                <input className="input flex-1" name="reason" required maxLength={500} placeholder={t("admin.user.adjustReason")} />
              </div>
              <button type="submit" className="btn-ghost btn-sm">
                {t("common.save")}
              </button>
            </form>
          ) : null}

          <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
            <form action={userStatusAction}>
              <input type="hidden" name="userId" value={id} />
              <input type="hidden" name="status" value={user.status === "active" ? "suspended" : "active"} />
              <input type="hidden" name="back" value={`/admin/users/${id}`} />
              <button className={user.status === "active" ? "btn-danger btn-sm" : "btn-primary btn-sm"} type="submit">
                {user.status === "active" ? (locale === "ar" ? "إيقاف الحساب" : "Suspend account") : locale === "ar" ? "تنشيط الحساب" : "Activate account"}
              </button>
            </form>
            <form action={logoutEverywhereAction}>
              <input type="hidden" name="userId" value={id} />
              <input type="hidden" name="back" value={`/admin/users/${id}`} />
              <button className="btn-ghost btn-sm" type="submit">
                {locale === "ar" ? "إنهاء الجلسات" : "Revoke sessions"}
              </button>
            </form>
          </div>
        </section>
      </div>

      {adjustments.length > 0 ? (
        <section className="card">
          <h2 className="h2">{t("admin.user.adjust")}</h2>
          <ul className="mt-3 divide-y divide-line/70 text-xs">
            {adjustments.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-sand">{row.reason}</span>
                <span className={`shrink-0 tabular-nums ${row.points_delta >= 0 ? "text-mint" : "text-danger"}`}>
                  {row.points_delta > 0 ? "+" : ""}
                  {row.points_delta}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <h2 className="h2">{t("admin.user.assessments")}</h2>
          <div className="mt-3 space-y-3">
            {assessments.map((row) => (
              <div key={row.id} className="rounded-xl border border-line bg-ink/40 p-3">
                <p className="text-[11px] text-muted">
                  {new Date(row.created_at).toLocaleDateString(locale)} · BMI {row.bmi} · {row.weight_kg} kg /{" "}
                  {row.height_cm} cm
                </p>
                <div className="mt-2 flex gap-2">
                  {[row.front_media_id, row.side_media_id, row.back_media_id].filter(Boolean).map((mediaId) => (
                    <a key={mediaId} href={signedUrl(mediaId!)} target="_blank" rel="noreferrer noopener">
                      <img
                        src={signedUrl(mediaId!)}
                        alt={t("ob.photos")}
                        className="h-24 w-20 rounded-lg border border-line object-cover"
                      />
                    </a>
                  ))}
                </div>
              </div>
            ))}
            {assessments.length === 0 ? <p className="text-xs text-muted">{t("common.noData")}</p> : null}
          </div>
        </section>

        <section className="card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="h2">{t("admin.user.submissions")}</h2>
            <Link href="/admin/reviews" className="chip hover:text-mint">
              {t("admin.nav.reviews")}
            </Link>
          </div>
          <ul className="mt-3 divide-y divide-line/70">
            {submissions.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 py-2.5 text-[11px]">
                <span className="min-w-0">
                  <span className="block truncate text-sand">
                    D{row.day_index} · {pick(locale, row.title_en, row.title_ar)}
                  </span>
                  <span className="text-muted">{new Date(row.submitted_at).toLocaleString(locale)}</span>
                </span>
                <StatusBadge status={row.status} label={t(statusKey(row.status))} />
              </li>
            ))}
            {submissions.length === 0 ? <li className="py-2 text-xs text-muted">{t("common.noData")}</li> : null}
          </ul>
        </section>
      </div>

      <section className="card">
        <h2 className="h2">{t("admin.user.payments")}</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-xs">
            <thead className="text-[10px] uppercase tracking-wider text-muted">
              <tr>
                <th className="py-2 text-start">{t("common.date")}</th>
                <th className="py-2 text-start">{t("admin.payments.ref")}</th>
                <th className="py-2 text-start">{t("common.amount")}</th>
                <th className="py-2 text-start">{t("common.status")}</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((row) => (
                <tr key={row.id} className="table-row">
                  <td className="py-2 text-muted">{new Date(row.created_at).toLocaleDateString(locale)}</td>
                  <td className="py-2 text-sand">{row.provider}</td>
                  <td className="py-2 text-sand">
                    <Money cents={row.amount_cents} currency={row.currency} />
                  </td>
                  <td className="py-2">
                    <StatusBadge status={row.status} label={row.status} />
                  </td>
                </tr>
              ))}
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-3 text-muted">
                    {t("common.noData")}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      <Link href="/admin/users" className="btn-ghost btn-sm">
        {t("common.back")}
      </Link>
    </div>
  );
}
