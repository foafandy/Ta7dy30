import Link from "next/link";
import { all } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT, pick, refundStateKey } from "@/lib/i18n";
import { computeSummary } from "@/lib/adherence";
import { PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  await requireAdmin();
  const locale = await getLocale();
  const t = makeT(locale);
  const { q, status } = await searchParams;
  const term = (q ?? "").trim();

  const rows = all<{
    id: string;
    email: string;
    status: string;
    created_at: string;
    full_name: string | null;
    current_weight_kg: number | null;
    enrollment_id: string | null;
    enrollment_status: string | null;
    final_score: number | null;
    refund_state: string | null;
    level_code: string | null;
    level_en: string | null;
    level_ar: string | null;
  }>(
    `SELECT u.id, u.email, u.status, u.created_at, p.full_name, p.current_weight_kg,
            e.id AS enrollment_id, e.status AS enrollment_status, e.final_score,
            e.refund_state, l.code AS level_code, l.name_en AS level_en, l.name_ar AS level_ar
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN challenge_enrollments e ON e.id = (
         SELECT id FROM challenge_enrollments WHERE user_id = u.id
          ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'awaiting_payment' THEN 1 ELSE 2 END,
                   created_at DESC LIMIT 1
       )
       LEFT JOIN fitness_levels l ON l.id = e.level_id
      WHERE u.role = 'client'
        AND (? = '' OR u.email LIKE ? OR p.full_name LIKE ?)
        AND (? = '' OR u.status = ?)
      ORDER BY u.created_at DESC LIMIT 200`,
    term,
    `%${term}%`,
    `%${term}%`,
    status ?? "",
    status ?? ""
  );

  return (
    <div className="space-y-4">
      <PageHeader eyebrow={t("admin.badge")} title={t("admin.users.title")} sub={`${rows.length} ${t("common.users")}`} />

      <form className="flex flex-wrap items-end gap-2">
        <label className="min-w-[200px] flex-1">
          <span className="label">{t("common.search")}</span>
          <input className="input" name="q" defaultValue={term} placeholder={t("admin.users.search")} />
        </label>
        <label>
          <span className="label">{t("common.status")}</span>
          <select className="input" name="status" defaultValue={status ?? ""}>
            <option value="">{t("common.all")}</option>
            <option value="active">{t("common.active")}</option>
            <option value="suspended">{locale === "ar" ? "موقوف" : "Suspended"}</option>
          </select>
        </label>
        <button type="submit" className="btn-primary btn-sm">
          {t("common.filter")}
        </button>
      </form>

      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-[var(--color-sand)]/[0.04] text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="px-4 py-3 text-start font-semibold">{t("common.user")}</th>
              <th className="px-4 py-3 text-start font-semibold">{t("common.level")}</th>
              <th className="px-4 py-3 text-start font-semibold">{t("common.status")}</th>
              <th className="px-4 py-3 text-start font-semibold">{t("admin.users.score")}</th>
              <th className="px-4 py-3 text-start font-semibold">{t("nav.refund")}</th>
              <th className="px-4 py-3 text-end font-semibold" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const score =
                row.enrollment_status === "active" && row.enrollment_id
                  ? computeSummary(row.enrollment_id).score
                  : row.final_score;
              return (
                <tr key={row.id} className="table-row">
                  <td className="px-4 py-3">
                    <Link href={`/admin/users/${row.id}`} className="block">
                      <span className="block font-medium text-sand">{row.full_name || "—"}</span>
                      <span className="block text-[11px] text-muted" dir="ltr">
                        {row.email}
                      </span>
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-[11px] text-muted">
                    {row.level_code ? `${row.level_code} · ${pick(locale, row.level_en, row.level_ar)}` : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      status={row.enrollment_status ?? "Pending"}
                      label={
                        row.enrollment_status === "active"
                          ? t("common.active")
                          : row.enrollment_status === "awaiting_payment"
                            ? t("common.pending")
                            : row.enrollment_status === "completed"
                              ? t("common.completed")
                              : t("common.noData")
                      }
                    />
                  </td>
                  <td className="px-4 py-3 tabular-nums text-sand">
                    {score != null ? `${Math.round(score)}%` : "—"}
                  </td>
                  <td className="px-4 py-3 text-[11px] text-muted">
                    {row.refund_state ? t(refundStateKey(row.refund_state)) : "—"}
                  </td>
                  <td className="px-4 py-3 text-end">
                    <Link href={`/admin/users/${row.id}`} className="btn-ghost btn-sm">
                      {t("admin.users.view")}
                    </Link>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-sm text-muted">
                  {t("common.noData")}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
