import { render, screen } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    EnterpriseAiAgentsWrapper,
    EnterpriseAiVisibilityProbe,
    EnterpriseLauncherMountedProbe,
} from './EnterpriseAiVisibilityProbe';

const mockUseApp = vi.fn();
const mockUseAiAgentButtonVisibility = vi.fn();
const mockUseIsLauncherMounted = vi.fn();

vi.mock('../../ext/agentBi/components/MitGlobalAiLauncher', () => ({
    MitGlobalAiLauncher: () => <div data-testid="mit-global-launcher" />,
}));

vi.mock('../../providers/App/useApp', () => ({
    default: () => mockUseApp(),
}));

vi.mock(
    '../../ee/features/aiCopilot/components/Launcher/AiAgentsCoreProvider',
    () => ({
        AiAgentsCoreProvider: ({ children }: PropsWithChildren) => (
            <div data-testid="core-provider">{children}</div>
        ),
    }),
);

vi.mock(
    '../../ee/features/aiCopilot/components/Launcher/AiAgentsGlobalProvider',
    () => ({
        AiAgentsGlobalProvider: ({ children }: PropsWithChildren) => (
            <div data-testid="global-provider">{children}</div>
        ),
    }),
);

vi.mock(
    '../../ee/features/aiCopilot/hooks/useAiAgentsButtonVisibility',
    () => ({
        useAiAgentButtonVisibility: () => mockUseAiAgentButtonVisibility(),
    }),
);

vi.mock(
    '../../ee/features/aiCopilot/components/Launcher/useIsLauncherMounted',
    () => ({
        useIsLauncherMounted: (projectUuid: string | undefined) =>
            mockUseIsLauncherMounted(projectUuid),
    }),
);

describe('EnterpriseAiVisibilityProbe (#4 MIT zero-422 guards)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockUseAiAgentButtonVisibility.mockReturnValue(true);
        mockUseIsLauncherMounted.mockReturnValue(true);
    });

    it('renders AiAgentsCoreProvider when health.data is undefined', () => {
        mockUseApp.mockReturnValue({ health: { data: undefined } });
        render(
            <EnterpriseAiAgentsWrapper>
                <span>app-child</span>
            </EnterpriseAiAgentsWrapper>,
        );

        expect(screen.getByTestId('core-provider')).toBeInTheDocument();
        expect(screen.queryByTestId('global-provider')).not.toBeInTheDocument();
    });

    it('renders AiAgentsCoreProvider and MitGlobalAiLauncher when authenticated in MIT mode', () => {
        mockUseApp.mockReturnValue({
            health: {
                data: { isAuthenticated: true, license: { valid: false } },
            },
        });
        render(
            <EnterpriseAiAgentsWrapper>
                <span>app-child</span>
            </EnterpriseAiAgentsWrapper>,
        );

        expect(screen.getByTestId('core-provider')).toBeInTheDocument();
        expect(screen.getByTestId('mit-global-launcher')).toBeInTheDocument();
        expect(screen.queryByTestId('global-provider')).not.toBeInTheDocument();
    });

    it('renders AiAgentsGlobalProvider only when license.valid is true', () => {
        mockUseApp.mockReturnValue({
            health: { data: { license: { valid: true } } },
        });
        render(
            <EnterpriseAiAgentsWrapper>
                <span>app-child</span>
            </EnterpriseAiAgentsWrapper>,
        );

        expect(screen.getByTestId('global-provider')).toBeInTheDocument();
        expect(screen.queryByTestId('core-provider')).not.toBeInTheDocument();
    });

    it('forwards visibility and launcher state through probe components', () => {
        const onVisibility = vi.fn();
        const onLauncher = vi.fn();
        render(
            <>
                <EnterpriseAiVisibilityProbe onChange={onVisibility} />
                <EnterpriseLauncherMountedProbe
                    projectUuid="proj-1"
                    onChange={onLauncher}
                />
            </>,
        );

        expect(onVisibility).toHaveBeenCalledWith(true);
        expect(mockUseIsLauncherMounted).toHaveBeenCalledWith('proj-1');
        expect(onLauncher).toHaveBeenCalledWith(true);
    });
});
