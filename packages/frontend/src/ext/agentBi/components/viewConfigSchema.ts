import type { AnalyticsTransformType } from './analyticsTransforms';

export type ViewScope = 'overview' | 'focused';

export type ConfigurableChartType =
    | 'bar'
    | 'stacked_bar'
    | 'line'
    | 'area'
    | 'combo_bar_line'
    | 'donut'
    | 'treemap'
    | 'radar'
    | 'funnel'
    | 'scatter'
    | 'kpi'
    | 'table';

export type ConfigurablePalette =
    | 'corporate'
    | 'ocean'
    | 'emerald'
    | 'sunset'
    | 'slate';

export type WidgetFilterOperator =
    | 'equals'
    | 'notEquals'
    | 'include'
    | 'greaterThan'
    | 'lessThan'
    | 'notNull';

export type WidgetFilterRule = {
    fieldId: string;
    operator: WidgetFilterOperator;
    value: string;
};

export type ConfigurableWidgetConfig = {
    amberMin: number;
    chartType: ConfigurableChartType;
    colSpan: 1 | 2 | 3;
    description?: string;
    dimensions: string[];
    dualAxis: boolean;
    exploreName: string;
    filters: WidgetFilterRule[];
    greenMin: number;
    id: string;
    limit: number;
    metrics: string[];
    palette: ConfigurablePalette;
    secondaryMetric?: string;
    sortDescending: boolean;
    sortField?: string;
    title: string;
    transform: AnalyticsTransformType;
    windowSize: number;
    zThreshold: number;
};

export type ConfigurableTabConfig = {
    columns: 1 | 2 | 3;
    description?: string;
    id: string;
    title: string;
    visible: boolean;
    widgets: ConfigurableWidgetConfig[];
};

export type ProjectViewConfig = {
    tabs: ConfigurableTabConfig[];
};

const STORAGE_PREFIX = 'agent-bi:view-config:v1';

const storageKey = (projectUuid: string, scope: ViewScope): string =>
    `${STORAGE_PREFIX}:${projectUuid}:${scope}`;

/** Creates a valid widget configuration with sensible defaults for Postgres or ClickHouse explores. */
export const createDefaultWidget = (
    overrides: Partial<ConfigurableWidgetConfig> = {},
): ConfigurableWidgetConfig => ({
    amberMin: 0.85,
    chartType: 'bar',
    colSpan: 1,
    dimensions: [],
    dualAxis: false,
    exploreName: '',
    filters: [],
    greenMin: 1.0,
    id: `widget_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    limit: 20,
    metrics: [],
    palette: 'corporate',
    sortDescending: true,
    title: 'Nuevo gráfico configurable',
    transform: 'none',
    windowSize: 3,
    zThreshold: 1.5,
    ...overrides,
});

/** Loads per-project configurable tabs for Vista General or Vista Enfocada from localStorage. */
export const loadViewConfig = (
    projectUuid: string,
    scope: ViewScope,
    defaults: ProjectViewConfig,
): ProjectViewConfig => {
    try {
        const raw = window.localStorage.getItem(storageKey(projectUuid, scope));
        if (!raw) return defaults;
        const parsed = JSON.parse(raw) as Partial<ProjectViewConfig>;
        if (!Array.isArray(parsed.tabs)) return defaults;
        return { tabs: parsed.tabs };
    } catch {
        return defaults;
    }
};

/** Persists per-project configurable tabs and widgets to localStorage. */
export const saveViewConfig = (
    projectUuid: string,
    scope: ViewScope,
    config: ProjectViewConfig,
): void => {
    try {
        window.localStorage.setItem(
            storageKey(projectUuid, scope),
            JSON.stringify(config),
        );
    } catch {
        // Ignore storage quota errors in restricted browser contexts.
    }
};

/** Restores the default preset for a project view scope. */
export const resetViewConfig = (
    projectUuid: string,
    scope: ViewScope,
    defaults: ProjectViewConfig,
): ProjectViewConfig => {
    try {
        window.localStorage.removeItem(storageKey(projectUuid, scope));
    } catch {
        // Ignore storage errors.
    }
    return defaults;
};

/** Serializes a view configuration for sharing or ClickHouse/Gold preset portability. */
export const exportViewConfigJson = (config: ProjectViewConfig): string =>
    JSON.stringify(config, null, 2);

/** Parses and validates an imported view configuration JSON string. */
export const importViewConfigJson = (raw: string): ProjectViewConfig => {
    const parsed = JSON.parse(raw) as Partial<ProjectViewConfig>;
    if (!parsed || !Array.isArray(parsed.tabs)) {
        throw new Error('Invalid view configuration JSON: missing tabs array.');
    }
    return {
        tabs: parsed.tabs.map((tab, index) => ({
            columns: tab.columns === 1 || tab.columns === 3 ? tab.columns : 2,
            description:
                typeof tab.description === 'string'
                    ? tab.description
                    : undefined,
            id:
                typeof tab.id === 'string' && tab.id
                    ? tab.id
                    : `tab_${index + 1}`,
            title:
                typeof tab.title === 'string' && tab.title
                    ? tab.title
                    : `Pestaña ${index + 1}`,
            visible: tab.visible !== false,
            widgets: Array.isArray(tab.widgets)
                ? tab.widgets.map((w) => createDefaultWidget(w))
                : [],
        })),
    };
};

export const PALETTE_COLORS: Record<ConfigurablePalette, string[]> = {
    corporate: [
        '#1456f0',
        '#0ea5e9',
        '#10b981',
        '#f59e0b',
        '#ef4444',
        '#8b5cf6',
    ],
    emerald: ['#059669', '#10b981', '#34d399', '#0d9488', '#0284c7', '#65a30d'],
    ocean: ['#0369a1', '#0284c7', '#0ea5e9', '#38bdf8', '#6366f1', '#14b8a6'],
    slate: ['#334155', '#475569', '#64748b', '#0f766e', '#d97706', '#dc2626'],
    sunset: ['#e11d48', '#f97316', '#f59e0b', '#8b5cf6', '#0ea5e9', '#10b981'],
};
