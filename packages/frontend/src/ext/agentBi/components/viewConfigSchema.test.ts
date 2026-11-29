import { beforeEach, describe, expect, it } from 'vitest';
import {
    createDefaultWidget,
    exportViewConfigJson,
    importViewConfigJson,
    loadViewConfig,
    resetViewConfig,
    saveViewConfig,
    type ProjectViewConfig,
} from './viewConfigSchema';

describe('viewConfigSchema', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it('falls back to default config and persists custom tabs/widgets per project and scope', () => {
        const defaults: ProjectViewConfig = {
            tabs: [
                {
                    columns: 2,
                    id: 'tab_custom',
                    title: 'Tab Inicial',
                    visible: true,
                    widgets: [
                        createDefaultWidget({ id: 'w1', title: 'Widget 1' }),
                    ],
                },
            ],
        };

        const initial = loadViewConfig('proj-1', 'overview', defaults);
        expect(initial.tabs).toHaveLength(1);
        expect(initial.tabs[0].widgets[0].title).toBe('Widget 1');

        const updated: ProjectViewConfig = {
            tabs: [
                ...initial.tabs,
                {
                    columns: 3,
                    id: 'tab_gold',
                    title: 'ClickHouse Gold',
                    visible: true,
                    widgets: [
                        createDefaultWidget({
                            chartType: 'combo_bar_line',
                            exploreName: 'gold_tareo_semanal',
                            id: 'w2',
                            title: 'Curva S Gold',
                            transform: 'cumulative_s_curve',
                        }),
                    ],
                },
            ],
        };
        saveViewConfig('proj-1', 'overview', updated);

        const reloaded = loadViewConfig('proj-1', 'overview', defaults);
        expect(reloaded.tabs).toHaveLength(2);
        expect(reloaded.tabs[1].widgets[0].transform).toBe(
            'cumulative_s_curve',
        );

        const serialized = exportViewConfigJson(reloaded);
        const imported = importViewConfigJson(serialized);
        expect(imported.tabs[1].title).toBe('ClickHouse Gold');

        const reset = resetViewConfig('proj-1', 'overview', defaults);
        expect(reset.tabs).toHaveLength(1);
    });
});
