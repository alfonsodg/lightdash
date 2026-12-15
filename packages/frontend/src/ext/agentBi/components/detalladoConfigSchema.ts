export type DetalladoFieldMapping = {
    proyectoCode: string;
    proyectoName: string;
    semana: string;
    disciplina: string;
    cuadrilla: string;
    categoriaObrero: string;
    faseOrigen: string;
    faseFinal: string;
    frente: string;
    totalHoras: string;
    empleadosCount: string;
    partesCount: string;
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
};

export type DetalladoGoldConfig = {
    sourceProjectUuid?: string;
    exploreName: string;
    fields: DetalladoFieldMapping;
    thresholds: DetalladoThresholds;
    classification: DetalladoClassificationRules;
};

export const DEFAULT_DETALLADO_GOLD_CONFIG: DetalladoGoldConfig = {
    sourceProjectUuid: '',
    exploreName: 'fct_tareo',
    fields: {
        proyectoCode: 'dim_proyecto_proyecto_bk',
        proyectoName: 'dim_proyecto_descripcion_proyecto',
        semana: 'dim_periodo_numero_semana',
        disciplina: 'dim_especialidad_descripcion_disciplina',
        cuadrilla: 'dim_cuadrilla_descripcion_cuadrilla',
        categoriaObrero: 'dim_categoria_obrero_descripcion_categoria_obrero',
        faseOrigen: 'dim_fase_origen_descripcion_fase',
        faseFinal: 'dim_fase_descripcion_fase',
        frente: 'dim_frente_descripcion_frente',
        totalHoras: 'fct_tareo_total_horas',
        empleadosCount: 'fct_tareo_empleados_count',
        partesCount: 'fct_tareo_partes_count',
    },
    thresholds: {
        revisarAlertPct: 3,
        refaseoToleranciaPct: 2,
        refaseoCriticoPct: 5,
        minHhCuadrilla: 150,
    },
    classification: {
        indirectosKeywords:
            'indirect,soporte,supervis,seguridad,calidad,topograf,jefe,gastos generales,administrac',
        campamentoKeywords: 'campamento,alojamiento,comedor',
        adicionalKeywords: 'adicional,retrabajo',
        standByKeywords: 'stand by,standby,parada,espera,paralizacion',
        otrosKeywords: 'no es obrero,preoper,otros,sin clasificar,preliminar',
    },
};

const storageKey = (projectUuid: string) =>
    `agentbi:detallado-config:${projectUuid}`;

/** Loads per-project configurable Gold (ClickHouse) mapping, thresholds, and classification rules. */
export function loadDetalladoConfig(projectUuid: string): DetalladoGoldConfig {
    const fallback = DEFAULT_DETALLADO_GOLD_CONFIG;
    if (typeof window === 'undefined') return fallback;
    try {
        const raw = window.localStorage.getItem(storageKey(projectUuid));
        if (!raw) return fallback;
        const parsed = JSON.parse(raw) as Partial<DetalladoGoldConfig>;
        return {
            sourceProjectUuid: parsed.sourceProjectUuid?.trim() ?? '',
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

/** Persists per-project configurable Gold mapping to localStorage. */
export function saveDetalladoConfig(
    projectUuid: string,
    config: DetalladoGoldConfig,
): void {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
        storageKey(projectUuid),
        JSON.stringify(config),
    );
}

/** Resets per-project configurable Gold mapping back to defaults. */
export function resetDetalladoConfig(projectUuid: string): DetalladoGoldConfig {
    if (typeof window !== 'undefined') {
        window.localStorage.removeItem(storageKey(projectUuid));
    }
    return DEFAULT_DETALLADO_GOLD_CONFIG;
}
