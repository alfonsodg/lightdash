import { describe, expect, it } from 'vitest';
import { applyAnalyticsTransform } from './analyticsTransforms';

describe('analyticsTransforms', () => {
    it('computes cumulative S-curve series for numeric metrics', () => {
        const rows = [
            { semana: 'S01', hh: 100 },
            { semana: 'S02', hh: 150 },
            { semana: 'S03', hh: 50 },
        ];
        const result = applyAnalyticsTransform(rows, {
            metricKeys: ['hh'],
            transform: 'cumulative_s_curve',
        });
        expect(result.rows.map((r) => r.hh_acum)).toEqual([100, 250, 300]);
        expect(result.addedKeys).toContain('hh_acum');
    });

    it('computes Pareto 80/20 sorted descending with cumulative percentage', () => {
        const rows = [
            { frente: 'B', hh: 20 },
            { frente: 'A', hh: 70 },
            { frente: 'C', hh: 10 },
        ];
        const result = applyAnalyticsTransform(rows, {
            metricKeys: ['hh'],
            transform: 'pareto_80_20',
        });
        expect(result.rows.map((r) => r.frente)).toEqual(['A', 'B', 'C']);
        expect(result.rows.map((r) => r.pareto_pct)).toEqual([70, 90, 100]);
        expect(result.addedKeys).toContain('pareto_pct');
    });

    it('computes moving average over the configured window', () => {
        const rows = [
            { semana: 'S01', pf: 1.0 },
            { semana: 'S02', pf: 0.8 },
            { semana: 'S03', pf: 0.9 },
            { semana: 'S04', pf: 1.3 },
        ];
        const result = applyAnalyticsTransform(rows, {
            metricKeys: ['pf'],
            transform: 'moving_average',
            windowSize: 2,
        });
        expect(result.rows.map((r) => r.pf_ma)).toEqual([1, 0.9, 0.85, 1.1]);
    });

    it('flags Z-score anomalies above the configured threshold', () => {
        const rows = [
            { semana: 'S01', hh: 100 },
            { semana: 'S02', hh: 102 },
            { semana: 'S03', hh: 98 },
            { semana: 'S04', hh: 100 },
            { semana: 'S05', hh: 260 },
        ];
        const result = applyAnalyticsTransform(rows, {
            metricKeys: ['hh'],
            transform: 'anomaly_zscore',
            zThreshold: 1.5,
        });
        expect(result.rows[4].is_anomaly).toBe(true);
        expect(result.rows[0].is_anomaly).toBe(false);
    });
});
