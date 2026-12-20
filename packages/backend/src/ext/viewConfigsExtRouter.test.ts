import { describe, expect, it } from 'vitest';
import { createViewConfigsExtRouter } from './viewConfigsExtRouter';

describe('viewConfigsExtRouter', () => {
    it('exports an Express router with view-configs, templates, and favorites routes', () => {
        const router = createViewConfigsExtRouter();
        expect(typeof router).toBe('function');
        const paths = router.stack
            .filter((layer) => layer.route)
            .map((layer) => layer.route?.path);
        expect(paths).toEqual(
            expect.arrayContaining([
                '/view-configs/:scope',
                '/templates',
                '/templates/:templateUuid',
                '/templates/favorites',
                '/templates/:templateId/favorite',
            ]),
        );
    });
});
