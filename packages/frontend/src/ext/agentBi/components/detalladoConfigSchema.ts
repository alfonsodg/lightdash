export type DetalladoFieldMapping = {
    proyectoCode: string;
    proyectoName: string;
    semana: string;
    disciplina: string;
    cuadrilla: string;
    categoriaObrero: string;
    faseOrigen: string;
    faseFinal: string;
    faseCode?: string;
    directoIndirecto?: string;
    frente: string;
    totalHoras: string;
    cantidadHoras?: string;
    empleadosCount: string;
    partesCount: string;
    registrosCount?: string;
};

export type DetalladoThresholds = {
    revisarAlertPct: number;
    refaseoToleranciaPct: number;
    refaseoCriticoPct: number;
    minHhCuadrilla: number;
};

export type DetalladoClassificationRules = {
    indirectosKeywords: string;
    campamentoKeywords: string;
    adicionalKeywords: string;
    standByKeywords: string;
    otrosKeywords: string;
    standByCodes?: string;
    adicionalCodePrefix?: string;
};

export type DetalladoGoldConfig = {
    sourceProjectUuid?: string;
    exploreName: string;
    fields: DetalladoFieldMapping;
    thresholds: DetalladoThresholds;
    classification: DetalladoClassificationRules;
};

/** Generic empty baseline; domain field mappings are supplied by external presets or user config. */
export const DEFAULT_DETALLADO_GOLD_CONFIG: DetalladoGoldConfig = {
    sourceProjectUuid: '',
    exploreName: '',
    fields: {
        proyectoCode: '',
        proyectoName: '',
        semana: '',
        disciplina: '',
        cuadrilla: '',
        categoriaObrero: '',
        faseOrigen: '',
        faseFinal: '',
        faseCode: '',
        directoIndirecto: '',
        frente: '',
        totalHoras: '',
        cantidadHoras: '',
        empleadosCount: '',
        partesCount: '',
        registrosCount: '',
    },
    thresholds: {
        revisarAlertPct: 3,
        refaseoToleranciaPct: 2,
        refaseoCriticoPct: 5,
        minHhCuadrilla: 150,
    },
    classification: {
        indirectosKeywords: '',
        campamentoKeywords: '',
        adicionalKeywords: '',
        standByKeywords: '',
        otrosKeywords: '',
        standByCodes: '',
        adicionalCodePrefix: '',
    },
};

const storageKey = (projectUuid: string) =>
    `agentbi:detallado-config:${projectUuid}`;

const mergeDetalladoWithBaseline = (
    presetDefaults?: DetalladoGoldConfig | null,
): DetalladoGoldConfig => {
    if (!presetDefaults) return DEFAULT_DETALLADO_GOLD_CONFIG;
    return {
        ...DEFAULT_DETALLADO_GOLD_CONFIG,
        ...presetDefaults,
        fields: {
            ...DEFAULT_DETALLADO_GOLD_CONFIG.fields,
            ...presetDefaults.fields,
        },
        thresholds: {
            ...DEFAULT_DETALLADO_GOLD_CONFIG.thresholds,
            ...presetDefaults.thresholds,
        },
        classification: {
            ...DEFAULT_DETALLADO_GOLD_CONFIG.classification,
            ...presetDefaults.classification,
        },
    };
};

/** Loads per-project configurable Detallado mapping, merging optional external preset defaults. */
export function loadDetalladoConfig(
    projectUuid: string,
    presetDefaults?: DetalladoGoldConfig | null,
): DetalladoGoldConfig {
    const fallback = mergeDetalladoWithBaseline(presetDefaults);
    if (typeof window === 'undefined') return fallback;
    try {
        const raw = window.localStorage.getItem(storageKey(projectUuid));
        if (!raw) return fallback;
        const parsed = JSON.parse(raw) as Partial<DetalladoGoldConfig>;
        return {
            sourceProjectUuid:
                parsed.sourceProjectUuid?.trim() ??
                fallback.sourceProjectUuid ??
                '',
            exploreName: parsed.exploreName?.trim() || fallback.exploreName,
            fields: {
                ...fallback.fields,
                ...(parsed.fields ?? {}),
            },
            thresholds: {
                ...fallback.thresholds,
                ...(parsed.thresholds ?? {}),
            },
            classification: {
                ...fallback.classification,
                ...(parsed.classification ?? {}),
            },
        };
    } catch {
        return fallback;
    }
}

/** Saves per-project Detallado configuration to browser storage. */
export function saveDetalladoConfig(
    projectUuid: string,
    config: DetalladoGoldConfig,
): void {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(
            storageKey(projectUuid),
            JSON.stringify(config),
        );
    } catch {
        // Ignore storage quota errors in restricted environments.
    }
}

/** Clears per-project Detallado overrides and restores preset or default baseline. */
export function resetDetalladoConfig(
    projectUuid: string,
    presetDefaults?: DetalladoGoldConfig | null,
): DetalladoGoldConfig {
    if (typeof window !== 'undefined') {
        try {
            window.localStorage.removeItem(storageKey(projectUuid));
        } catch {
            // Ignore storage errors.
        }
    }
    return presetDefaults ?? DEFAULT_DETALLADO_GOLD_CONFIG;
}
