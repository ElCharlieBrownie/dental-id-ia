import type { LucideIcon } from "lucide-react";

interface StatCardProps {
  icon: LucideIcon;
  label: string;
  value: string;
  hint: string;
}

/** Dashboard indicator card (visual only; data is DEMO in this phase). */
export function StatCard({ icon: Icon, label, value, hint }: StatCardProps) {
  return (
    <div className="stat-card">
      <span className="stat-card-icon">
        <Icon aria-hidden="true" size={20} />
      </span>
      <span className="stat-card-value">{value}</span>
      <span className="stat-card-label">{label}</span>
      <span className="stat-card-hint">{hint}</span>
    </div>
  );
}
