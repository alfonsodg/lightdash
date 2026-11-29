import { Button, Grid, Group, Paper, Stack, Tabs, Text } from '@mantine/core';
import { IconPlus, IconSettings } from '@tabler/icons-react';
import { useEffect, useMemo, useState, type FC } from 'react';
import { ConfigurableWidgetCard } from './ConfigurableWidgetCard';
import { ViewConfigDrawer } from './ViewConfigDrawer';
import {
    createDefaultWidget,
    loadViewConfig,
    resetViewConfig,
    saveViewConfig,
    type ConfigurableTabConfig,
    type ConfigurableWidgetConfig,
    type ProjectViewConfig,
    type ViewScope,
} from './viewConfigSchema';

type Props = {
    defaultConfig: ProjectViewConfig;
    onFocusWidget?: (
        widget: ConfigurableWidgetConfig,
        rows: Record<string, unknown>[],
    ) => void;
    onPinWidget?: (
        widget: ConfigurableWidgetConfig,
        rows: Record<string, unknown>[],
    ) => void;
    projectUuid: string;
    scope: ViewScope;
};

export const ConfigurableTabsSection: FC<Props> = ({
    defaultConfig,
    onFocusWidget,
    onPinWidget,
    projectUuid,
    scope,
}) => {
    const [config, setConfig] = useState<ProjectViewConfig>(() =>
        loadViewConfig(projectUuid, scope, defaultConfig),
    );
    const visibleTabs = useMemo(
        () => config.tabs.filter((t) => t.visible),
        [config.tabs],
    );
    const [activeTabId, setActiveTabId] = useState<string>(
        () => visibleTabs[0]?.id ?? config.tabs[0]?.id ?? '',
    );
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [editingWidget, setEditingWidget] =
        useState<ConfigurableWidgetConfig | null>(null);

    useEffect(() => {
        setConfig(loadViewConfig(projectUuid, scope, defaultConfig));
    }, [defaultConfig, projectUuid, scope]);

    const activeTab = useMemo(
        () =>
            config.tabs.find((t) => t.id === activeTabId) ??
            visibleTabs[0] ??
            config.tabs[0] ??
            null,
        [activeTabId, config.tabs, visibleTabs],
    );

    const persist = (next: ProjectViewConfig) => {
        setConfig(next);
        saveViewConfig(projectUuid, scope, next);
    };

    const handleAddTab = () => {
        const id = `tab_${Date.now()}`;
        const newTab: ConfigurableTabConfig = {
            columns: 2,
            id,
            title: `Pestaña ${config.tabs.length + 1}`,
            visible: true,
            widgets: [createDefaultWidget({ title: 'Nuevo gráfico' })],
        };
        persist({ tabs: [...config.tabs, newTab] });
        setActiveTabId(id);
        setEditingWidget(newTab.widgets[0]);
        setDrawerOpen(true);
    };

    const handleAddWidget = () => {
        if (!activeTab) return;
        const created = createDefaultWidget({
            exploreName: activeTab.widgets[0]?.exploreName ?? '',
            title: `Gráfico ${activeTab.widgets.length + 1}`,
        });
        persist({
            tabs: config.tabs.map((t) =>
                t.id === activeTab.id
                    ? { ...t, widgets: [...t.widgets, created] }
                    : t,
            ),
        });
        setEditingWidget(created);
        setDrawerOpen(true);
    };

    const handleSaveTab = (updatedTab: ConfigurableTabConfig) => {
        persist({
            tabs: config.tabs.map((t) =>
                t.id === updatedTab.id ? updatedTab : t,
            ),
        });
    };

    const handleSaveWidget = (
        tabId: string,
        updatedWidget: ConfigurableWidgetConfig,
    ) => {
        persist({
            tabs: config.tabs.map((t) =>
                t.id === tabId
                    ? {
                          ...t,
                          widgets: t.widgets.map((w) =>
                              w.id === updatedWidget.id ? updatedWidget : w,
                          ),
                      }
                    : t,
            ),
        });
    };

    const handleDuplicateWidget = (widget: ConfigurableWidgetConfig) => {
        if (!activeTab) return;
        const copy = createDefaultWidget({
            ...widget,
            id: `widget_${Date.now()}`,
            title: `${widget.title} (copia)`,
        });
        persist({
            tabs: config.tabs.map((t) =>
                t.id === activeTab.id
                    ? { ...t, widgets: [...t.widgets, copy] }
                    : t,
            ),
        });
    };

    const handleDeleteWidget = (widgetId: string) => {
        if (!activeTab) return;
        persist({
            tabs: config.tabs.map((t) =>
                t.id === activeTab.id
                    ? {
                          ...t,
                          widgets: t.widgets.filter((w) => w.id !== widgetId),
                      }
                    : t,
            ),
        });
    };

    return (
        <Paper p="md" radius="md" withBorder>
            <Stack gap="sm">
                <Group justify="space-between" wrap="wrap">
                    <Stack gap={2}>
                        <Text fw={700} size="sm">
                            Pestañas y gráficos configurables (Bronze /
                            ClickHouse Gold)
                        </Text>
                        <Text c="dimmed" size="xs">
                            Configura explore, dimensiones, métricas, Curva S,
                            Pareto 80/20, media móvil o anomalías por
                            componente.
                        </Text>
                    </Stack>
                    <Group gap="xs">
                        <Button
                            leftSection={<IconPlus size={14} />}
                            size="xs"
                            variant="light"
                            onClick={handleAddTab}
                        >
                            Nueva pestaña
                        </Button>
                        <Button
                            disabled={!activeTab}
                            leftSection={<IconPlus size={14} />}
                            size="xs"
                            variant="default"
                            onClick={handleAddWidget}
                        >
                            Nuevo gráfico
                        </Button>
                        <Button
                            disabled={!activeTab}
                            leftSection={<IconSettings size={14} />}
                            size="xs"
                            variant="subtle"
                            onClick={() => {
                                setEditingWidget(null);
                                setDrawerOpen(true);
                            }}
                        >
                            Configurar pestaña
                        </Button>
                    </Group>
                </Group>

                {visibleTabs.length > 0 && activeTab && (
                    <Tabs
                        value={activeTab.id}
                        onChange={(v) => v && setActiveTabId(v)}
                    >
                        <Tabs.List>
                            {visibleTabs.map((tab) => (
                                <Tabs.Tab key={tab.id} value={tab.id}>
                                    {tab.title}
                                </Tabs.Tab>
                            ))}
                        </Tabs.List>

                        <Tabs.Panel pt="sm" value={activeTab.id}>
                            <Grid>
                                {activeTab.widgets.map((widget) => {
                                    const baseCols = Math.max(
                                        1,
                                        Math.min(
                                            12,
                                            Math.round(
                                                (12 / activeTab.columns) *
                                                    widget.colSpan,
                                            ),
                                        ),
                                    );
                                    return (
                                        <Grid.Col
                                            key={widget.id}
                                            span={{ base: 12, md: baseCols }}
                                        >
                                            <ConfigurableWidgetCard
                                                onConfigure={(w) => {
                                                    setEditingWidget(w);
                                                    setDrawerOpen(true);
                                                }}
                                                onDelete={handleDeleteWidget}
                                                onDuplicate={
                                                    handleDuplicateWidget
                                                }
                                                onFocus={onFocusWidget}
                                                onPin={onPinWidget}
                                                projectUuid={projectUuid}
                                                widget={widget}
                                            />
                                        </Grid.Col>
                                    );
                                })}
                            </Grid>
                        </Tabs.Panel>
                    </Tabs>
                )}
            </Stack>

            <ViewConfigDrawer
                fullConfig={config}
                opened={drawerOpen}
                projectUuid={projectUuid}
                tab={activeTab}
                widget={editingWidget}
                onClose={() => setDrawerOpen(false)}
                onImportConfig={(imported) => {
                    persist(imported);
                    setActiveTabId(imported.tabs[0]?.id ?? '');
                }}
                onResetDefaults={() => {
                    const reset = resetViewConfig(
                        projectUuid,
                        scope,
                        defaultConfig,
                    );
                    setConfig(reset);
                    setActiveTabId(reset.tabs[0]?.id ?? '');
                    setDrawerOpen(false);
                }}
                onSaveTab={handleSaveTab}
                onSaveWidget={handleSaveWidget}
            />
        </Paper>
    );
};
