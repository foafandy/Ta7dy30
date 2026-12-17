import { all } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { getLocale } from "@/lib/locale";
import { makeT } from "@/lib/i18n";
import { getConfig } from "@/lib/adherence";
import { aiStatus } from "@/lib/ai/provider";
import { updateWeightsAction } from "@/app/actions/admin";
import { Field, Notice, PageHeader, StatusBadge } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; e?: string }>;
}) {
  await requireAdmin();
  const locale = await getLocale();
  const t = makeT(locale);
  const { msg, e } = await searchParams;
  const config = getConfig();
  const ai = aiStatus();
  const logs = all<{
    id: string;
    action: string;
    entity: string;
    entity_id: string | null;
    actor_role: string | null;
    created_at: string;
    meta: string | null;
  }>(`SELECT id, action, entity, entity_id, actor_role, created_at, meta FROM audit_logs ORDER BY created_at DESC LIMIT 60`);

  return (
    <div className="space-y-4">
      <PageHeader eyebrow={t("admin.badge")} title={t("admin.settings.title")} />
      {msg ? <Notice tone="good">{t("common.saved")}</Notice> : null}
      {e ? <Notice tone="danger">{e === "weights" ? t("admin.settings.weightsNote") : t("common.error")}</Notice> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card">
          <h2 className="h2">{t("admin.settings.weights")}</h2>
          <p className="mt-1 text-xs text-muted">{t("admin.settings.weightsNote")}</p>
          <form action={updateWeightsAction} className="mt-4 space-y-3">
            <input type="hidden" name="back" value="/admin/settings" />
            <div className="grid grid-cols-3 gap-2">
              <Field label={t("dash.workoutCompletion")}>
                <input className="input" name="workout" type="number" step="1" min={0} max={100} defaultValue={config.workoutWeight} dir="ltr" />
              </Field>
              <Field label={t("dash.nutritionCompliance")}>
                <input className="input" name="nutrition" type="number" step="1" min={0} max={100} defaultValue={config.nutritionWeight} dir="ltr" />
              </Field>
              <Field label={t("report.habitAdherence")}>
                <input className="input" name="tracking" type="number" step="1" min={0} max={100} defaultValue={config.trackingWeight} dir="ltr" />
              </Field>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <Field label={t("admin.settings.autoApprove")}>
                <input className="input" name="autoApprove" type="number" step="1" min={50} max={100} defaultValue={config.autoApproveNutrition} dir="ltr" />
              </Field>
              <Field label={t("admin.settings.minConfidence")}>
                <input className="input" name="minConfidence" type="number" step="1" min={0} max={100} defaultValue={config.minConfidence} dir="ltr" />
              </Field>
              <Field label={t("admin.settings.weightInterval")}>
                <input className="input" name="interval" type="number" step="1" min={1} max={30} defaultValue={config.weightCheckInterval} dir="ltr" />
              </Field>
            </div>
            <button type="submit" className="btn-primary btn-sm">
              {t("common.saveChanges")}
            </button>
          </form>
        </section>

        <section className="card">
          <div className="flex items-center justify-between gap-2">
            <h2 className="h2">{t("admin.settings.aiStatus")}</h2>
            <StatusBadge status={ai.enabled ? "Approved" : "Pending"} label={ai.enabled ? "ON" : "OFF"} />
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted">
            {ai.enabled
              ? t("admin.settings.aiOn", { provider: `${ai.provider} · ${ai.model ?? ""}` })
              : t("admin.settings.aiOff")}
          </p>
          <div className="mt-4 rounded-xl border border-line bg-[var(--color-sand)]/[0.03] p-3 text-[11px] leading-relaxed text-muted">
            <p className="font-semibold text-sand">{t("checkout.pending")}</p>
            <p className="mt-1">
              {locale === "ar"
                ? "بوابة الدفع الافتراضية تسجّل عملية يدوية يؤكدها الأدمن. لا تُنفَّذ أي عملية مالية تلقائية."
                : "The default payment provider records a manual payment confirmed by an admin. No automatic money movement occurs."}
            </p>
          </div>
        </section>
      </div>

      <section className="card">
        <h2 className="h2">{t("admin.settings.audit")}</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[600px] text-[11px]">
            <thead className="text-[10px] uppercase tracking-wider text-muted">
              <tr>
                <th className="py-2 text-start">{t("common.date")}</th>
                <th className="py-2 text-start">{t("common.actions")}</th>
                <th className="py-2 text-start">{t("common.details")}</th>
                <th className="py-2 text-start">Role</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id} className="table-row">
                  <td className="py-2 text-muted">{new Date(log.created_at).toLocaleString(locale)}</td>
                  <td className="py-2 text-sand">{log.action}</td>
                  <td className="py-2 text-muted">
                    {log.entity}
                    {log.entity_id ? ` · ${log.entity_id.slice(0, 12)}` : ""}
                  </td>
                  <td className="py-2 text-muted">{log.actor_role ?? "—"}</td>
                </tr>
              ))}
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-3 text-muted">
                    {t("admin.settings.noAudit")}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
