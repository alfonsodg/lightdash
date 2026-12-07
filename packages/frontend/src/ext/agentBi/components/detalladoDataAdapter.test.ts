import { describe, expect, it } from 'vitest';
import { DEFAULT_DETALLADO_GOLD_CONFIG } from './detalladoConfigSchema';
import {
    classifyFlowType,
    classifyObreraCategory,
} from './detalladoDataAdapter';

describe('detalladoDataAdapter classification rules', () => {
    it('classifies HH obreras categories from configurable keywords', () => {
        const rules = DEFAULT_DETALLADO_GOLD_CONFIG.classification;
        expect(classifyObreraCategory('OPERARIO', 'ENCOFRADOS', rules)).toBe(
            'directos',
        );
        expect(
            classifyObreraCategory('JEFE DE GRUPO', 'SUPERVISION', rules),
        ).toBe('indirectos');
        expect(
            classifyObreraCategory('OPERARIO', 'STAND BY POR LLUVIA', rules),
        ).toBe('standBy');
        expect(
            classifyObreraCategory('PEON', 'CAMPAMENTOS & OFICINAS', rules),
        ).toBe('campamento');
    });

    it('classifies Refaseo flow buckets consistently', () => {
        const rules = DEFAULT_DETALLADO_GOLD_CONFIG.classification;
        expect(classifyFlowType('ACERO DE REFUERZO', rules)).toBe('Directo');
        expect(classifyFlowType('PERSONAL DE SOPORTE', rules)).toBe(
            'Indirecto/Otros',
        );
        expect(classifyFlowType('STAND BY EQUIPO', rules)).toBe('Stand by');
    });
});
