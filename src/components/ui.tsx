import Link from "next/link";
import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  sub,
  action,
}: {
  eyebrow?: string;
  title: string;
  sub?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow mb-2">{eyebrow}</p> : null}
        <h1 className="h1">{title}</h1>
        {sub ? <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">{sub}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function Card({
  children,
  className = "",
  as = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "li";
}) {
  const Tag = as;
  return <Tag className={`card ${className}`}>{children}</Tag>;
}

export function Stat({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "default" | "good" | "warn" | "bad";
}) {
  const toneClass =
    tone === "good"
      ? "text-mint"
      : tone === "warn"
        ? "text-amber"
        : tone === "bad"
          ? "text-danger"
          : "text-[var(--color-sand)]";
  return (
    <div className="card-tight">
      <p className="text-[11px] font-semibold uppercase tracking-[0.13em] text-muted">{label}</p>
      <p className={`mt-2 text-2xl font-extrabold tabular-nums ${toneClass}`}>{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted">{sub}</p> : null}
    </div>
  );
}

const STATUS_TONE: Record<string, string> = {
  Approved: "border-mint/30 bg-mint/10 text-mint",
  Verified: "border-mint/30 bg-mint/10 text-mint",
  Rejected: "border-danger/30 bg-danger/10 text-danger",
  "Under Review": "border-amber/30 bg-amber/10 text-amber",
  "Needs Review": "border-amber/30 bg-amber/10 text-amber",
  Submitted: "border-sky-600/30 bg-sky-500/10 text-sky-700",
  Pending: "border-line bg-[var(--color-sand)]/5 text-muted",
  active: "border-mint/30 bg-mint/10 text-mint",
  completed: "border-[var(--color-sand)]/15 bg-[var(--color-sand)]/5 text-[var(--color-sand)]",
  awaiting_payment: "border-amber/30 bg-amber/10 text-amber",
  cancelled: "border-line bg-[var(--color-sand)]/5 text-muted",
  paid: "border-mint/30 bg-mint/10 text-mint",
  failed: "border-danger/30 bg-danger/10 text-danger",
  refunded: "border-sky-600/30 bg-sky-500/10 text-sky-700",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const tone = STATUS_TONE[status] ?? "border-line bg-[var(--color-sand)]/5 text-muted";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${tone}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {label ?? status}
    </span>
  );
}

export function Ring({
  value,
  size = 132,
  stroke = 11,
  label,
  sub,
}: {
  value: number;
  size?: number;
  stroke?: number;
  label?: string;
  sub?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = (clamped / 100) * circumference;
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(16,35,26,0.08)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="url(#ringGradient)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference}`}
          className="transition-all duration-700"
        />
        <defs>
          <linearGradient id="ringGradient" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0f9d63" />
            <stop offset="100%" stopColor="#0a5f3a" />
          </linearGradient>
        </defs>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-extrabold tabular-nums text-[var(--color-sand)]">{Math.round(clamped)}%</span>
        {label ? <span className="mt-0.5 text-[10px] uppercase tracking-[0.15em] text-muted">{label}</span> : null}
        {sub ? <span className="text-[10px] text-muted">{sub}</span> : null}
      </div>
    </div>
  );
}

export function Bar({
  value,
  tone = "mint",
}: {
  value: number;
  tone?: "mint" | "amber" | "danger";
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const color =
    tone === "danger"
      ? "bg-danger"
      : tone === "amber"
        ? "bg-amber"
        : "bg-gradient-to-r from-mint to-leaf";
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--color-sand)]/8">
      <div className={`h-full rounded-full ${color} transition-all duration-500`} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function MetricBar({
  label,
  value,
  detail,
}: {
  label: string;
  value: number;
  detail?: string;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
        <span className="font-medium text-sand/90">{label}</span>
        <span className="tabular-nums text-muted">{detail ?? `${Math.round(value)}%`}</span>
      </div>
      <Bar value={value} tone={value >= 80 ? "mint" : value >= 50 ? "amber" : "danger"} />
    </div>
  );
}

export function Empty({
  title,
  body,
  action,
  href,
}: {
  title: string;
  body?: string;
  action?: string;
  href?: string;
}) {
  return (
    <div className="card flex flex-col items-center gap-3 py-12 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-2xl border border-line bg-[var(--color-sand)]/5 text-mint">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M12 3v18M3 12h18" strokeLinecap="round" />
        </svg>
      </div>
      <p className="font-semibold text-[var(--color-sand)]">{title}</p>
      {body ? <p className="max-w-md text-sm text-muted">{body}</p> : null}
      {action && href ? (
        <Link href={href} className="btn-primary mt-1">
          {action}
        </Link>
      ) : null}
    </div>
  );
}

export function Field({
  label,
  children,
  hint,
  className = "",
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[11px] leading-relaxed text-muted">{hint}</span> : null}
    </label>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "warn" | "danger" | "good";
  children: ReactNode;
}) {
  const map = {
    info: "border-line bg-[var(--color-sand)]/5 text-muted",
    warn: "border-amber/30 bg-amber/8 text-amber/90",
    danger: "border-danger/30 bg-danger/8 text-danger",
    good: "border-mint/30 bg-mint/8 text-mint/90",
  };
  return <div className={`rounded-xl border px-4 py-3 text-xs leading-relaxed ${map[tone]}`}>{children}</div>;
}

export function Money({ cents, currency }: { cents: number; currency: string }) {
  return (
    <span className="tabular-nums">
      {(cents / 100).toFixed(2)} {currency}
    </span>
  );
}

export function Bars({
  values,
  labels,
}: {
  values: number[];
  labels?: string[];
}) {
  return (
    <div className="flex h-32 items-end gap-1.5">
      {values.map((v, i) => (
        <div key={i} className="group relative flex flex-1 flex-col items-center gap-1">
          <div className="flex h-24 w-full items-end">
            <div
              className="w-full rounded-t-md bg-gradient-to-t from-leaf/40 to-mint transition-all hover:from-leaf/70"
              style={{ height: `${Math.max(3, Math.min(100, v))}%` }}
              title={`${labels?.[i] ?? i + 1}: ${Math.round(v)}%`}
            />
          </div>
          <span className="text-[9px] text-muted">{labels?.[i] ?? i + 1}</span>
        </div>
      ))}
    </div>
  );
}

export function SectionTitle({
  title,
  action,
  sub,
}: {
  title: string;
  action?: ReactNode;
  sub?: string;
}) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        <h2 className="h2">{title}</h2>
        {sub ? <p className="mt-1 text-xs text-muted">{sub}</p> : null}
      </div>
      {action}
    </div>
  );
}
