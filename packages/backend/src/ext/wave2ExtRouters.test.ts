import { describe, expect, it } from 'vitest';
import { createGovernanceExtRouter } from './governanceExtRouter';
import { createPersonasExtRouter } from './personasExtRouter';
import { createVerifiedAnswersExtRouter } from './verifiedAnswersExtRouter';

const routePaths = (
    router: ReturnType<typeof createVerifiedAnswersExtRouter>,
) =>
    router.stack
        .filter((layer) => layer.route)
        .map((layer) => layer.route?.path);

describe('Wave 2 extension routers (#8, #9, #10)', () => {
    it('exports Verified Answers routes (#8)', () => {
        const paths = routePaths(createVerifiedAnswersExtRouter());
        expect(paths).toEqual(
            expect.arrayContaining([
                '/verified-answers',
                '/verified-answers/:verifiedUuid',
            ]),
        );
    });

    it('exports Multi-Agent Personas routes (#9)', () => {
        const paths = routePaths(createPersonasExtRouter());
        expect(paths).toEqual(
            expect.arrayContaining([
                '/personas',
                '/personas/:agentUuid',
                '/personas/:agentUuid/versions',
            ]),
        );
    });

    it('exports Governance, Suggestions, and Share routes (#10)', () => {
        const paths = routePaths(createGovernanceExtRouter());
        expect(paths).toEqual(
            expect.arrayContaining([
                '/suggestions',
                '/shares/:shareToken',
                '/governance/summary',
                '/governance/settings',
            ]),
        );
    });
});
