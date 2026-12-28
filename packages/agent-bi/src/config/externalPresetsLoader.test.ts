import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
    loadExternalPresets,
    loadExternalSkills,
    selectPresetForProject,
} from './externalPresetsLoader';

const tempDirs: string[] = [];

const makeTempDir = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-bi-presets-'));
    tempDirs.push(dir);
    return dir;
};

afterEach(() => {
    while (tempDirs.length > 0) {
        const dir = tempDirs.pop();
        if (dir) {
            fs.rmSync(dir, { force: true, recursive: true });
        }
    }
});

describe('externalPresetsLoader', () => {
    it('returns null when presetsPath is undefined or missing', () => {
        expect(loadExternalPresets(undefined)).toBeNull();
        expect(loadExternalPresets('/nonexistent/presets.json')).toBeNull();
    });

    it('loads a valid presets file and selects matching preset by explore name', () => {
        const dir = makeTempDir();
        const filePath = path.join(dir, 'presets.json');
        fs.writeFileSync(
            filePath,
            JSON.stringify({
                defaultPreset: 'ops-preset',
                presets: [
                    {
                        detallado: {
                            classification: {
                                adicionalKeywords: 'extra',
                                campamentoKeywords: 'camp',
                                indirectosKeywords: 'support',
                                otrosKeywords: 'other',
                                standByKeywords: 'idle',
                            },
                            exploreName: 'fact_worklogs',
                            fields: {
                                cantidadHoras: 'fact_worklogs_hours_bucket',
                                categoriaObrero: 'dim_worker_category',
                                cuadrilla: 'dim_crew_name',
                                disciplina: 'dim_discipline_name',
                                empleadosCount: 'fact_worklogs_workers',
                                faseFinal: 'dim_phase_final',
                                faseOrigen: 'dim_phase_origin',
                                frente: 'dim_front_name',
                                partesCount: 'fact_worklogs_reports',
                                proyectoCode: 'dim_project_code',
                                proyectoName: 'dim_project_name',
                                registrosCount: 'fact_worklogs_rows',
                                semana: 'dim_period_week',
                                totalHoras: 'fact_worklogs_total_hours',
                            },
                            thresholds: {
                                minHhCuadrilla: 100,
                                refaseoCriticoPct: 5,
                                refaseoToleranciaPct: 2,
                                revisarAlertPct: 3,
                            },
                        },
                        id: 'ops-preset',
                        label: 'Operations Analytics',
                        matchExplore: 'fact_worklogs',
                        matchProjectNamePattern: 'warehouse|analytics',
                        personalizado: {
                            exploreName: 'fact_worklogs',
                            metricOptions: [
                                {
                                    label: 'Total Hours',
                                    value: 'fact_worklogs_total_hours',
                                },
                            ],
                        },
                    },
                ],
                version: '1.0',
            }),
            'utf8',
        );

        const loaded = loadExternalPresets(filePath);
        expect(loaded).not.toBeNull();
        expect(loaded?.presets).toHaveLength(1);

        const matched = selectPresetForProject(loaded, {
            exploreNames: ['dim_project', 'fact_worklogs'],
            projectName: 'Analytics Warehouse',
        });
        expect(matched?.id).toBe('ops-preset');

        const unmatched = selectPresetForProject(loaded, {
            exploreNames: ['orders', 'customers'],
            projectName: 'Jaffle Shop',
        });
        expect(unmatched).toBeNull();
    });

    it('returns null on malformed presets JSON without throwing', () => {
        const dir = makeTempDir();
        const filePath = path.join(dir, 'bad.json');
        fs.writeFileSync(filePath, '{not-json', 'utf8');
        expect(loadExternalPresets(filePath)).toBeNull();
    });

    it('loads enabled external skill files from a directory and filters by explore', () => {
        const dir = makeTempDir();
        fs.writeFileSync(
            path.join(dir, 'skill-worklogs.json'),
            JSON.stringify({
                enabled: true,
                manifest: {
                    description: 'Worklogs schema hints',
                    instructions: [
                        'Use fact_worklogs_total_hours for total hours.',
                    ],
                    name: 'Worklogs Fast Path',
                },
                matchExplore: 'fact_worklogs',
                slug: 'worklogs-fast-path',
                version: '1.0.0',
            }),
            'utf8',
        );
        fs.writeFileSync(
            path.join(dir, 'skill-disabled.json'),
            JSON.stringify({
                enabled: false,
                manifest: {
                    description: 'Disabled',
                    instructions: ['Should not load'],
                    name: 'Disabled Skill',
                },
                slug: 'disabled-skill',
                version: '1.0.0',
            }),
            'utf8',
        );
        // Non-skill presets file in the same directory must be ignored cleanly.
        fs.writeFileSync(
            path.join(dir, 'presets.json'),
            JSON.stringify({ presets: [], version: '1.0' }),
            'utf8',
        );

        const matched = loadExternalSkills(dir, ['fact_worklogs']);
        expect(matched).toHaveLength(1);
        expect(matched[0].slug).toBe('worklogs-fast-path');
        expect(matched[0].content).toContain(
            'Use fact_worklogs_total_hours for total hours.',
        );

        const otherProject = loadExternalSkills(dir, ['orders']);
        expect(otherProject).toHaveLength(0);
    });

    it('accepts extended fields and classification keys plus future properties via passthrough (#24)', () => {
        const dir = makeTempDir();
        const filePath = path.join(dir, 'extended-presets.json');
        fs.writeFileSync(
            filePath,
            JSON.stringify({
                customRootMeta: true,
                presets: [
                    {
                        detallado: {
                            classification: {
                                adicionalCodePrefix: 'ADD-',
                                adicionalKeywords: 'extra',
                                campamentoKeywords: 'camp',
                                futureRule: 'ok',
                                indirectosKeywords: 'support',
                                otrosKeywords: 'other',
                                standByCodes: ['900', '901'],
                                standByKeywords: 'idle',
                            },
                            exploreName: 'fact_worklogs',
                            fields: {
                                cantidadHoras: 'fact_worklogs_hours_bucket',
                                categoriaObrero: 'dim_worker_category',
                                cuadrilla: 'dim_crew_name',
                                directoIndirecto: 'dim_cost_type',
                                disciplina: 'dim_discipline_name',
                                empleadosCount: 'fact_worklogs_workers',
                                faseCode: 'dim_phase_code',
                                faseFinal: 'dim_phase_final',
                                faseOrigen: 'dim_phase_origin',
                                frente: 'dim_front_name',
                                futureField: 'dim_future',
                                partesCount: 'fact_worklogs_reports',
                                personaDiaHoras:
                                    'fact_worklogs_person_day_hours',
                                proyectoCode: 'dim_project_code',
                                proyectoName: 'dim_project_name',
                                registrosCount: 'fact_worklogs_rows',
                                semana: 'dim_period_week',
                                totalHoras: 'fact_worklogs_total_hours',
                            },
                            thresholds: {
                                minHhCuadrilla: 100,
                                refaseoCriticoPct: 5,
                                refaseoToleranciaPct: 2,
                                revisarAlertPct: 3,
                            },
                        },
                        id: 'ext-preset',
                        label: 'Extended Preset',
                        matchExplore: 'fact_worklogs',
                    },
                ],
                version: '1.0',
            }),
            'utf8',
        );

        const loaded = loadExternalPresets(filePath);
        expect(loaded).not.toBeNull();
        expect(loaded?.presets[0]?.detallado?.fields.faseCode).toBe(
            'dim_phase_code',
        );
        expect(loaded?.presets[0]?.detallado?.fields.directoIndirecto).toBe(
            'dim_cost_type',
        );
        expect(loaded?.presets[0]?.detallado?.fields.personaDiaHoras).toBe(
            'fact_worklogs_person_day_hours',
        );
        expect(
            loaded?.presets[0]?.detallado?.classification.standByCodes,
        ).toEqual(['900', '901']);
        expect(
            loaded?.presets[0]?.detallado?.classification.adicionalCodePrefix,
        ).toBe('ADD-');
    });
});
