export interface Page<T> { items: T[]; next_cursor: string | null; has_more: boolean }
export interface Household { id: string; name: string; version: number; adults_count: number; children_count: number }
export interface Profile { id: string; email: string; display_name: string; version: number; membership: { role: string } | null }
export interface Transaction { id: string; type: string; operation_date: string; amount_minor: number; category_id: string | null; merchant: string | null; description: string | null; original_transaction_id: string | null; categorization_method: string; category_confidence: string | null; category_model_version: string | null; version: number }
export interface Category { id: string; name: string; type: string; system_code: string | null; version: number }
export interface Budget { version: number; total_limit_minor: number | null; planned_income_minor: number | null; usage_percent: number | null; remaining_minor: number | null; net_expense_minor: number; category_limits: {category_id: string; limit_minor: number}[] }
export interface Goal { id: string; title: string; target_minor: number; target_date: string; status: string; version: number; accumulated_minor: number; progress_percent: number; suggested_monthly_minor: number | null }
export interface Contribution { id: string; signed_amount_minor: number; occurred_on: string; note: string | null; version: number }
export interface Summary { income_minor: number; net_expense_minor: number; cashflow_minor: number; budget_remaining_minor: number | null }
export interface Metric { category_id: string | null; category_name: string | null; gross_expense_minor: number; net_expense_minor: number; share_percent: number | null }
export interface ForecastMetrics { origins: number; mae_minor: number | null; rmse_minor: number | null; wape: number | null; interval_origins: number; interval_coverage: number | null }
export interface Forecast { availability: string; target_month: string; predicted_minor: number | null; predicted_income_minor: number | null; income_lower_minor: number | null; income_upper_minor: number | null; interval_level: number | null; history_start: string | null; history_end: string | null; evaluation: Record<string, { method: string; metrics: Record<string, ForecastMetrics> }> | null; lower_minor: number | null; upper_minor: number | null; model_version: string | null }
export interface Anomaly { id: string; rule_code: string; explanation: string; actual_minor: number; baseline_minor: number; transaction_id: string | null; status: string }
export interface Recommendation { id: string; text: string; facts: Record<string, unknown>; status: string }

export interface MonthlyPoint {
  month: string;
  confirmed: boolean;
  income_minor: number;
  net_expense_minor: number;
  categories: { category_id: string | null; category_name: string | null; net_expense_minor: number; operations: number }[];
}
