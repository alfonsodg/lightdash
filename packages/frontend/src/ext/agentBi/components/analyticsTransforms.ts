export type AnalyticsTransformType =
    | 'none'
    | 'cumulative_s_curve'
    | 'pareto_80_20'
    | 'moving_average'
    | 'anomaly_zscore';

export type TransformInput = {
    metricKeys: string[];
    transform: AnalyticsTransformType;
    windowSize?: number;
    zThreshold?: number;
};

export type TransformOutput = {
    addedKeys: string[];
    rows: Record<string, unknown>[];
};

const toNum = (value: unknown): number => {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
        const parsed = Number(value.replace(/,/g, ''));
        return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
};

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * Applies a deterministic, warehouse-agnostic analytical transform to query result rows.
 * Supports S-curve accumulation, Pareto 80/20, moving average, and Z-score anomaly flags.
 */
export const applyAnalyticsTransform = (
    rows: Record<string, unknown>[],
    input: TransformInput,
): TransformOutput => {
    if (
        rows.length === 0 ||
        input.transform === 'none' ||
        input.metricKeys.length === 0
    ) {
        return { addedKeys: [], rows };
    }

    const primaryKey = input.metricKeys[0];

    if (input.transform === 'cumulative_s_curve') {
        const running: Record<string, number> = {};
        const addedKeys = input.metricKeys.map((k) => `${k}_acum`);
        const nextRows = rows.map((row) => {
            const copy: Record<string, unknown> = { ...row };
            for (const key of input.metricKeys) {
                running[key] = (running[key] ?? 0) + toNum(row[key]);
                copy[`${key}_acum`] = round2(running[key]);
            }
            return copy;
        });
        return { addedKeys, rows: nextRows };
    }

    if (input.transform === 'pareto_80_20') {
        const sorted = [...rows].sort(
            (a, b) => toNum(b[primaryKey]) - toNum(a[primaryKey]),
        );
        const total = sorted.reduce(
            (acc, r) => acc + Math.max(0, toNum(r[primaryKey])),
            0,
        );
        let cumulative = 0;
        const nextRows = sorted.map((row) => {
            cumulative += Math.max(0, toNum(row[primaryKey]));
            const pct = total > 0 ? round2((cumulative / total) * 100) : 0;
            return { ...row, pareto_pct: pct };
        });
        return { addedKeys: ['pareto_pct'], rows: nextRows };
    }

    if (input.transform === 'moving_average') {
        const win = Math.max(2, Math.min(12, input.windowSize ?? 3));
        const maKey = `${primaryKey}_ma`;
        const nextRows = rows.map((row, index) => {
            const start = Math.max(0, index - win + 1);
            const slice = rows.slice(start, index + 1);
            const avg =
                slice.reduce((acc, item) => acc + toNum(item[primaryKey]), 0) /
                slice.length;
            return { ...row, [maKey]: round2(avg) };
        });
        return { addedKeys: [maKey], rows: nextRows };
    }

    // anomaly_zscore
    const threshold = Math.max(0.5, input.zThreshold ?? 1.5);
    const values = rows.map((r) => toNum(r[primaryKey]));
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance =
        values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
    const std = Math.sqrt(variance);
    const nextRows = rows.map((row, i) => {
        const z = std > 0 ? (values[i] - mean) / std : 0;
        return {
            ...row,
            is_anomaly: Math.abs(z) >= threshold,
            z_score: round2(z),
        };
    });
    return { addedKeys: ['z_score'], rows: nextRows };
};
