import { all } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") return new Response("Forbidden", { status: 403 });

  const rows = all<{
    email: string;
    full_name: string | null;
    status: string;
    level: string;
    final_score: number | null;
    refund_state: string;
    started_at: string | null;
    price_cents: number | null;
    payment_status: string | null;
  }>(
    `SELECT u.email, p.full_name, e.status, l.code AS level, e.final_score, e.refund_state,
            e.started_at,
            (SELECT amount_cents FROM payments WHERE enrollment_id = e.id ORDER BY created_at DESC LIMIT 1) AS price_cents,
            (SELECT status FROM payments WHERE enrollment_id = e.id ORDER BY created_at DESC LIMIT 1) AS payment_status
       FROM challenge_enrollments e
       JOIN users u ON u.id = e.user_id
       LEFT JOIN user_profiles p ON p.user_id = u.id
       LEFT JOIN fitness_levels l ON l.id = e.level_id
      ORDER BY e.created_at DESC`
  );

  const header = "email,name,status,level,final_score,refund_state,started_at,amount_cents,payment_status";
  const body = rows
    .map((row) =>
      [
        row.email,
        row.full_name ?? "",
        row.status,
        row.level,
        row.final_score ?? "",
        row.refund_state,
        row.started_at ?? "",
        row.price_cents ?? "",
        row.payment_status ?? "",
      ]
        .map((cell) => `"${String(cell).replaceAll('"', '""')}"`)
        .join(",")
    )
    .join("\n");

  return new Response(`${header}\n${body}\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="ta7dy30-enrollments-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
