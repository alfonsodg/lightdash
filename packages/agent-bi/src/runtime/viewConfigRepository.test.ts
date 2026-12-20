import { describe, expect, it, vi } from 'vitest';
import {
    createViewConfigStore,
    ViewConfigStoreError,
} from './viewConfigRepository';

const ORG_UUID = '11111111-1111-4111-8111-111111111111';
const PROJECT_UUID = '22222222-2222-4222-8222-222222222222';
const USER_UUID = '33333333-3333-4333-8333-333333333333';
const TEMPLATE_UUID = '44444444-4444-4444-8444-444444444444';

describe('viewConfigRepository', () => {
    it('upserts and reads a scoped project view config', async () => {
        const query = vi.fn().mockResolvedValue({
            rows: [
                {
                    config_json: { exploreName: 'orders' },
                    config_uuid: TEMPLATE_UUID,
                    organization_uuid: ORG_UUID,
                    project_uuid: PROJECT_UUID,
                    scope: 'detallado',
                    updated_at: '2026-12-20T05:00:00.000Z',
                    updated_by: USER_UUID,
                },
            ],
        });
        const store = createViewConfigStore({ query });

        const saved = await store.upsertViewConfig({
            configJson: { exploreName: 'orders' },
            organizationUuid: ORG_UUID,
            projectUuid: PROJECT_UUID,
            scope: 'detallado',
            updatedBy: USER_UUID,
        });

        expect(saved.scope).toBe('detallado');
        expect(saved.configJson).toEqual({ exploreName: 'orders' });
        expect(query.mock.calls[0]?.[0]).toContain(
            'INSERT INTO "agent_ext"."view_configs"',
        );
    });

    it('rejects invalid scope values before hitting the database', async () => {
        const query = vi.fn();
        const store = createViewConfigStore({ query });

        await expect(
            store.getViewConfig(PROJECT_UUID, 'bad scope!'),
        ).rejects.toBeInstanceOf(ViewConfigStoreError);
        expect(query).not.toHaveBeenCalled();
    });

    it('lists project-visible and user-owned templates and creates a personal template', async () => {
        const query = vi.fn().mockResolvedValue({
            rows: [
                {
                    badge: 'Personal',
                    category: 'mine',
                    created_at: '2026-12-20T05:00:00.000Z',
                    created_by: USER_UUID,
                    description: 'Orders by month',
                    organization_uuid: ORG_UUID,
                    project_uuid: PROJECT_UUID,
                    spec_json: {
                        chartType: 'bar',
                        metric: 'orders_total',
                        seriesBy: '',
                        title: 'Orders by month',
                        topN: 10,
                        xAxis: 'orders_month',
                    },
                    tags: ['sales'],
                    template_uuid: TEMPLATE_UUID,
                    title: 'Orders by month',
                    updated_at: '2026-12-20T05:00:00.000Z',
                    visibility: 'personal',
                },
            ],
        });
        const store = createViewConfigStore({ query });

        const created = await store.createTemplate({
            badge: 'Personal',
            category: 'mine',
            createdBy: USER_UUID,
            description: 'Orders by month',
            organizationUuid: ORG_UUID,
            projectUuid: PROJECT_UUID,
            specJson: {
                chartType: 'bar',
                metric: 'orders_total',
                seriesBy: '',
                title: 'Orders by month',
                topN: 10,
                xAxis: 'orders_month',
            },
            tags: ['sales'],
            title: 'Orders by month',
            visibility: 'personal',
        });

        expect(created.templateUuid).toBe(TEMPLATE_UUID);
        expect(created.visibility).toBe('personal');

        const list = await store.listTemplates(PROJECT_UUID, USER_UUID);
        expect(list).toHaveLength(1);
        expect(list[0].title).toBe('Orders by month');
    });

    it('persists and lists template favorites per user and project', async () => {
        const query = vi
            .fn()
            .mockResolvedValueOnce({ rows: [] })
            .mockResolvedValueOnce({
                rows: [{ template_id: 'tpl-1' }, { template_id: 'tpl-2' }],
            });
        const store = createViewConfigStore({ query });

        await store.setFavorite(PROJECT_UUID, USER_UUID, 'tpl-1', true);
        const favs = await store.listFavorites(PROJECT_UUID, USER_UUID);

        expect(favs).toEqual(['tpl-1', 'tpl-2']);
        expect(query.mock.calls[0]?.[0]).toContain(
            'INSERT INTO "agent_ext"."template_favorites"',
        );
    });
});
