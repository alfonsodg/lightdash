import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { OrchestratorSkill } from '../runtime/agentOrchestrator';

/** Option entry used by configurable metric, dimension, or series selectors. */
const selectorOptionSchema = z.object({
    label: z.string().min(1),
    value: z.string(),
});

/** Builder specification for a chart or table preset. */
const builderSpecSchema = z.object({
    chartType: z.enum(['bar', 'stack', 'line', 'table', 'kpi']),
    metric: z.string().min(1),
    seriesBy: z.string(),
    title: z.string().min(1),
    topN: z.number().int().positive(),
    xAxis: z.string().min(1),
});

/** Predefined template entry rendered in the custom builder gallery. */
const templateItemSchema = z.object({
    author: z.string().min(1),
    badge: z.string().min(1),
    category: z.enum(['org', 'area', 'mine']),
    description: z.string(),
    favorites: z.number().int().nonnegative().default(0),
    forks: z.number().int().nonnegative().default(0),
    id: z.string().min(1),
    spec: builderSpecSchema,
    tags: z.array(z.string()).default([]),
    title: z.string().min(1),
});

/** Configurable Detallado/General field mapping, thresholds, and classification rules. */
const detalladoPresetSchema = z
    .object({
        classification: z
            .object({
                adicionalCodePrefix: z.string().optional(),
                adicionalKeywords: z.string(),
                campamentoKeywords: z.string(),
                indirectosKeywords: z.string(),
                otrosKeywords: z.string(),
                standByCodes: z
                    .union([z.array(z.string()), z.string()])
                    .optional(),
                standByKeywords: z.string(),
            })
            .passthrough(),
        exploreName: z.string().min(1),
        fields: z
            .object({
                cantidadHoras: z.string().optional(),
                categoriaObrero: z.string(),
                cuadrilla: z.string(),
                directoIndirecto: z.string().optional(),
                disciplina: z.string(),
                empleadosCount: z.string(),
                faseCode: z.string().optional(),
                faseFinal: z.string(),
                faseOrigen: z.string(),
                frente: z.string(),
                partesCount: z.string(),
                personaDiaHoras: z.string().optional(),
                proyectoCode: z.string(),
                proyectoName: z.string(),
                registrosCount: z.string().optional(),
                semana: z.string(),
                totalHoras: z.string(),
            })
            .passthrough(),
        sourceProjectUuid: z.string().optional(),
        thresholds: z
            .object({
                minHhCuadrilla: z.number().nonnegative(),
                refaseoCriticoPct: z.number().nonnegative(),
                refaseoToleranciaPct: z.number().nonnegative(),
                revisarAlertPct: z.number().nonnegative(),
            })
            .passthrough(),
    })
    .passthrough();

/** Configurable Personalizado dataset entry allowing multiple explores per project. */
const personalizadoDatasetSchema = z
    .object({
        defaultCommandIndex: z.number().int().nonnegative().optional(),
        defaultFavoriteIds: z.array(z.string()).optional(),
        dimensionOptions: z.array(selectorOptionSchema).optional(),
        exploreName: z.string().min(1),
        id: z.string().min(1),
        label: z.string().min(1),
        metricOptions: z.array(selectorOptionSchema).optional(),
        officialTemplates: z.array(templateItemSchema).optional(),
        seriesOptions: z.array(selectorOptionSchema).optional(),
        sourceLabel: z.string().optional(),
        subtitle: z.string().optional(),
        suggestedCommands: z
            .array(
                z.object({
                    label: z.string().min(1),
                    spec: builderSpecSchema,
                }),
            )
            .optional(),
    })
    .passthrough();

/** Configurable Personalizado builder options, commands, and templates. */
const personalizadoPresetSchema = z
    .object({
        datasets: z.array(personalizadoDatasetSchema).optional(),
        defaultCommandIndex: z.number().int().nonnegative().optional(),
        defaultFavoriteIds: z.array(z.string()).optional(),
        dimensionOptions: z.array(selectorOptionSchema).optional(),
        exploreName: z.string().min(1),
        metricOptions: z.array(selectorOptionSchema).optional(),
        officialTemplates: z.array(templateItemSchema).optional(),
        seriesOptions: z.array(selectorOptionSchema).optional(),
        sourceLabel: z.string().optional(),
        subtitle: z.string().optional(),
        suggestedCommands: z
            .array(
                z.object({
                    label: z.string().min(1),
                    spec: builderSpecSchema,
                }),
            )
            .optional(),
    })
    .passthrough();

/** Configurable initial Progress / Performance view mapping (#32). */
const progressPresetSchema = z
    .object({
        exploreName: z.string().min(1),
        fields: z
            .object({
                actividadAvance: z.string().optional(),
                area: z.string(),
                disciplina: z.string(),
                documento: z.string().optional(),
                documentosCount: z.string(),
                fase: z.string(),
                faseCode: z.string().optional(),
                frente: z.string(),
                hhGanadas: z.string(),
                lineasCount: z.string(),
                metradoGanado: z.string(),
                partidaVenta: z.string().optional(),
                porcentajePonderado: z.string(),
                proyectoCode: z.string(),
                proyectoName: z.string(),
                semana: z.string(),
                unidadMetrado: z.string(),
            })
            .passthrough(),
        performanceNotice: z
            .object({
                message: z.string().min(1),
                pendingTables: z.array(z.string()).default([]),
                title: z.string().min(1),
            })
            .optional(),
        subtitle: z.string().optional(),
        tabLabel: z.string().optional(),
        title: z.string().optional(),
    })
    .passthrough();

/** Single external project preset definition. */
export const externalPresetSchema = z
    .object({
        detallado: detalladoPresetSchema.optional(),
        id: z.string().min(1),
        label: z.string().min(1),
        matchExplore: z.string().min(1).optional(),
        matchProjectNamePattern: z.string().min(1).optional(),
        matchProjectUuid: z.string().min(1).optional(),
        palette: z
            .object({
                colors: z.array(z.string().min(1)).min(1),
                name: z.string().min(1),
            })
            .optional(),
        personalizado: personalizadoPresetSchema.optional(),
        progress: progressPresetSchema.optional(),
    })
    .passthrough();

/** Top-level external presets file schema (`AGENT_BI_PRESETS_PATH`). */
export const externalPresetsFileSchema = z
    .object({
        defaultPreset: z.string().optional(),
        presets: z.array(externalPresetSchema),
        version: z.string().default('1.0'),
    })
    .passthrough();

export type ExternalPreset = z.output<typeof externalPresetSchema>;
export type ExternalPresetsFile = z.output<typeof externalPresetsFileSchema>;

/** File-mounted external Project Skill schema (`AGENT_BI_SKILLS_PATH`). */
const externalSkillFileSchema = z.object({
    enabled: z.boolean().default(true),
    manifest: z.object({
        description: z.string().default(''),
        instructions: z.array(z.string().min(1)).min(1),
        name: z.string().min(1),
    }),
    matchExplore: z.string().min(1).optional(),
    slug: z.string().min(1),
    version: z.string().default('1.0.0'),
});

/**
 * Loads and validates an external Agent BI presets JSON file from disk.
 * Returns null safely when unset, unreadable, or invalid so core boot never fails.
 */
export function loadExternalPresets(
    presetsPath: string | undefined,
): ExternalPresetsFile | null {
    if (!presetsPath || presetsPath.trim().length === 0) {
        return null;
    }
    try {
        if (!fs.existsSync(presetsPath)) {
            return null;
        }
        const raw = fs.readFileSync(presetsPath, 'utf8');
        const parsed = externalPresetsFileSchema.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : null;
    } catch {
        return null;
    }
}

/**
 * Selects the best matching external preset for a Lightdash project based on
 * explicit UUID, explore name match, project name regex, or an unfiltered default.
 */
export function selectPresetForProject(
    file: ExternalPresetsFile | null,
    context: {
        exploreNames?: string[];
        projectName?: string;
        projectUuid?: string;
    },
): ExternalPreset | null {
    if (!file || file.presets.length === 0) {
        return null;
    }
    const lowerExplores = new Set(
        (context.exploreNames ?? []).map((e) => e.trim().toLowerCase()),
    );

    if (context.projectUuid) {
        const byUuid = file.presets.find(
            (p) => p.matchProjectUuid === context.projectUuid,
        );
        if (byUuid) return byUuid;
    }

    if (lowerExplores.size > 0) {
        const byExplore = file.presets.find(
            (p) =>
                p.matchExplore !== undefined &&
                lowerExplores.has(p.matchExplore.trim().toLowerCase()),
        );
        if (byExplore) return byExplore;
    }

    if (context.projectName) {
        for (const preset of file.presets) {
            if (preset.matchProjectNamePattern) {
                try {
                    if (
                        new RegExp(preset.matchProjectNamePattern, 'i').test(
                            context.projectName,
                        )
                    ) {
                        return preset;
                    }
                } catch {
                    // Ignore invalid regex patterns in external config files.
                }
            }
        }
    }

    if (file.defaultPreset) {
        const fallback = file.presets.find((p) => p.id === file.defaultPreset);
        if (
            fallback &&
            !fallback.matchExplore &&
            !fallback.matchProjectUuid &&
            !fallback.matchProjectNamePattern
        ) {
            return fallback;
        }
    }

    return null;
}

/**
 * Loads enabled Project Skills from a JSON file or directory of JSON files
 * (`AGENT_BI_SKILLS_PATH`), optionally filtering by active project explores.
 */
export function loadExternalSkills(
    skillsPath: string | undefined,
    exploreNames?: string[],
): OrchestratorSkill[] {
    if (!skillsPath || skillsPath.trim().length === 0) {
        return [];
    }
    try {
        if (!fs.existsSync(skillsPath)) {
            return [];
        }
        const stat = fs.statSync(skillsPath);
        const files = stat.isDirectory()
            ? fs
                  .readdirSync(skillsPath)
                  .filter((name) => name.endsWith('.json'))
                  .sort()
                  .map((name) => path.join(skillsPath, name))
            : [skillsPath];

        const lowerExplores =
            exploreNames && exploreNames.length > 0
                ? new Set(exploreNames.map((e) => e.trim().toLowerCase()))
                : null;

        const loaded: OrchestratorSkill[] = [];
        for (const filePath of files) {
            try {
                const raw = fs.readFileSync(filePath, 'utf8');
                const parsed = externalSkillFileSchema.safeParse(
                    JSON.parse(raw),
                );
                if (parsed.success && parsed.data.enabled) {
                    const skill = parsed.data;
                    const exploreMatches =
                        !skill.matchExplore ||
                        lowerExplores === null ||
                        lowerExplores.has(
                            skill.matchExplore.trim().toLowerCase(),
                        );
                    if (exploreMatches) {
                        const header = skill.manifest.description
                            ? `${skill.manifest.name}: ${skill.manifest.description}\n`
                            : `${skill.manifest.name}\n`;
                        loaded.push({
                            content: `${header}${skill.manifest.instructions.join('\n')}`,
                            slug: skill.slug,
                        });
                    }
                }
            } catch {
                // Ignore unrelated or malformed JSON files in the directory.
            }
        }
        return loaded;
    } catch {
        return [];
    }
}
