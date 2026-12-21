import { describe, expect, it } from 'vitest';
import {
    computeGeneralKpis,
    groupTopCategoriesWithOther,
} from './generalOverviewHelpers';

describe('generalOverviewHelpers (#19)', () => {
    it('keeps top 6 categories and folds remaining tail into Otras so sums reconcile 100%', () => {
        const totals = new Map<string, number>([
            ['CIVIL', 2255530],
            ['MECANICA', 450606],
            ['GENERAL', 420734],
            ['ELECTRICIDAD', 211236],
            ['Sin clasificar', 26161],
            ['CALIDAD', 13653],
            ['NO INFORMADO', 1540],
            ['EXTRA', 500],
        ]);
        const result = groupTopCategoriesWithOther(totals, 6);
        expect(result.categories).toEqual([
            'CIVIL',
            'MECANICA',
            'GENERAL',
            'ELECTRICIDAD',
            'Sin clasificar',
            'CALIDAD',
            'Otras',
        ]);
        expect(result.isOther('NO INFORMADO')).toBe(true);
        expect(result.isOther('EXTRA')).toBe(true);
        expect(result.isOther('CIVIL')).toBe(false);
    });

    it('computes accurate partesOk and partesRevisar counts in KPIs', () => {
        const kpis = computeGeneralKpis([
            {
                proyectoCode: 'P1',
                proyectoName: 'Proj 1',
                semanaNum: 66,
                semanaLabel: 'S66',
                horas: 123065,
                partes: 1119,
                partesOk: 1117,
                partesRevisar: 2,
                empleados: 2069,
                status: 'Revisar',
            },
            {
                proyectoCode: 'P1',
                proyectoName: 'Proj 1',
                semanaNum: 63,
                semanaLabel: 'S63',
                horas: 113338,
                partes: 1086,
                partesOk: 1086,
                partesRevisar: 0,
                empleados: 1924,
                status: 'OK',
            },
        ]);
        expect(kpis.partes).toBe(2205);
        expect(kpis.okCount).toBe(2203);
        expect(kpis.revCount).toBe(2);
        expect(kpis.pendCount).toBe(0);
        expect(kpis.okPct).toBeCloseTo((2203 / 2205) * 100, 3);
    });
});
