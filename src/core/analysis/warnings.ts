/**
 * Result analysis module — inspects query results and generates
 * structured warnings about statistical caveats, null columns, etc.
 */

export interface ResultWarning {
  type: "small_n" | "null_column" | "asymmetric_window";
  severity: "info" | "warning";
  message: string;
}

// -- Column-name pattern matchers --

const COUNT_PATTERNS =
  /^(n|count|total|eligible|cohort_size|sample_size|num_users|user_count|users|cnt)$/i;

const RATE_PATTERNS =
  /^.*(rate|pct|percent|retention|conversion|ratio|share).*$/i;

const PERIOD_LENGTH_PATTERNS =
  /^.*(days|period|window|duration|length).*$/i;

const BEFORE_PATTERNS = /^.*(before|pre_|prior).*$/i;
const AFTER_PATTERNS = /^.*(after|post_|subsequent).*$/i;

// -- Public API --

export function generateResultWarnings(
  sql: string,
  rows: Record<string, unknown>[],
  columns: string[]
): ResultWarning[] {
  if (rows.length === 0) return [];

  const warnings: ResultWarning[] = [];
  warnings.push(...detectSmallN(rows, columns));
  warnings.push(...detectNullColumns(rows, columns));
  warnings.push(...detectAsymmetricWindows(sql, rows, columns));
  return warnings;
}

// -- Detectors --

/**
 * Detect small sample sizes alongside rate/percentage columns.
 * Flags when count < 30 appears in the same result set as a rate column.
 */
export function detectSmallN(
  rows: Record<string, unknown>[],
  columns: string[]
): ResultWarning[] {
  const countCols = columns.filter((c) => COUNT_PATTERNS.test(c));
  const rateCols = columns.filter((c) => RATE_PATTERNS.test(c));

  if (countCols.length === 0 || rateCols.length === 0) return [];

  const smallNRows: { row: number; col: string; value: number }[] = [];

  for (let i = 0; i < rows.length; i++) {
    for (const col of countCols) {
      const val = Number(rows[i][col]);
      if (!isNaN(val) && val > 0 && val < 30) {
        smallNRows.push({ row: i, col, value: val });
      }
    }
  }

  if (smallNRows.length === 0) return [];

  const minN = Math.min(...smallNRows.map((r) => r.value));
  const affectedRows = smallNRows.length;

  return [
    {
      type: "small_n",
      severity: "warning",
      message:
        `${affectedRows} row(s) contain rate/percentage values based on small sample sizes ` +
        `(smallest n=${minN}). Results are directional only and may not be statistically significant. ` +
        `Interpret with caution and report the sample size alongside any percentages.`,
    },
  ];
}

/**
 * Detect columns that are entirely null/empty or mostly null.
 * Helps distinguish "not instrumented" from "genuinely null-valued."
 */
export function detectNullColumns(
  rows: Record<string, unknown>[],
  columns: string[]
): ResultWarning[] {
  if (rows.length === 0) return [];

  const warnings: ResultWarning[] = [];

  for (const col of columns) {
    const values = rows.map((r) => r[col]);
    const nullOrEmpty = values.filter(
      (v) => v === null || v === undefined || v === ""
    );
    const nullRate = nullOrEmpty.length / values.length;

    if (nullRate === 1.0) {
      warnings.push({
        type: "null_column",
        severity: "warning",
        message:
          `Column '${col}' is entirely null/empty across all ${rows.length} rows. ` +
          `This may indicate the property is not yet instrumented in the data model ` +
          `rather than being genuinely null-valued. Verify with describe_dataset.`,
      });
    } else if (nullRate >= 0.8) {
      warnings.push({
        type: "null_column",
        severity: "info",
        message:
          `Column '${col}' is null/empty in ${Math.round(nullRate * 100)}% of rows ` +
          `(${nullOrEmpty.length}/${rows.length}). This may reflect partial instrumentation.`,
      });
    }
  }

  return warnings;
}

/**
 * Detect asymmetric before/after comparison windows.
 * Flags when SQL contains before/after patterns and period columns
 * show materially different lengths.
 */
export function detectAsymmetricWindows(
  sql: string,
  rows: Record<string, unknown>[],
  columns: string[]
): ResultWarning[] {
  const sqlLower = sql.toLowerCase();

  const hasBefore =
    sqlLower.includes("before") || sqlLower.includes("pre_");
  const hasAfter =
    sqlLower.includes("after") || sqlLower.includes("post_");

  if (!hasBefore || !hasAfter) return [];

  const beforeCols = columns.filter(
    (c) => BEFORE_PATTERNS.test(c) && PERIOD_LENGTH_PATTERNS.test(c)
  );
  const afterCols = columns.filter(
    (c) => AFTER_PATTERNS.test(c) && PERIOD_LENGTH_PATTERNS.test(c)
  );

  if (beforeCols.length === 0 || afterCols.length === 0) return [];

  const warnings: ResultWarning[] = [];

  for (const bCol of beforeCols) {
    for (const aCol of afterCols) {
      for (const row of rows) {
        const bVal = Number(row[bCol]);
        const aVal = Number(row[aCol]);

        if (isNaN(bVal) || isNaN(aVal) || bVal <= 0 || aVal <= 0) continue;

        const ratio = Math.max(bVal, aVal) / Math.min(bVal, aVal);
        if (ratio > 1.5) {
          warnings.push({
            type: "asymmetric_window",
            severity: "warning",
            message:
              `Before/after comparison windows appear asymmetric ` +
              `(${bCol}=${bVal} vs ${aCol}=${aVal}). Results may not be directly comparable. ` +
              `Consider normalizing to per-day rates or using equal-length windows.`,
          });
          return warnings;
        }
      }
    }
  }

  return warnings;
}
