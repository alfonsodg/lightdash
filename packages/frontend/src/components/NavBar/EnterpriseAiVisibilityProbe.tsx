import { useEffect, type FC, type PropsWithChildren } from 'react';
import { AiAgentsCoreProvider } from '../../ee/features/aiCopilot/components/Launcher/AiAgentsCoreProvider';
import { AiAgentsGlobalProvider } from '../../ee/features/aiCopilot/components/Launcher/AiAgentsGlobalProvider';
import { useIsLauncherMounted } from '../../ee/features/aiCopilot/components/Launcher/useIsLauncherMounted';
import { useAiAgentButtonVisibility } from '../../ee/features/aiCopilot/hooks/useAiAgentsButtonVisibility';
import { MitGlobalAiLauncher } from '../../ext/agentBi/components/MitGlobalAiLauncher';
import useApp from '../../providers/App/useApp';

type Props = {
    onChange: (visible: boolean) => void;
};

/**
 * Isolates the EE `useAiAgentButtonVisibility` hook inside a conditionally
 * mounted component so MIT deployments (`health.license.valid === false`)
 * never mount it or trigger 422 `/api/v1/aiAgents/settings` calls.
 */
export const EnterpriseAiVisibilityProbe: FC<Props> = ({ onChange }) => {
    const visible = useAiAgentButtonVisibility();
    useEffect(() => {
        onChange(visible);
    }, [onChange, visible]);
    return null;
};

/**
 * Isolates the EE `useIsLauncherMounted` hook so MIT dashboard routes never
 * query EE AI settings when `health.license.valid === false`.
 */
export const EnterpriseLauncherMountedProbe: FC<{
    onChange: (mounted: boolean) => void;
    projectUuid: string | undefined;
}> = ({ onChange, projectUuid }) => {
    const mounted = useIsLauncherMounted(projectUuid);
    useEffect(() => {
        onChange(mounted);
    }, [mounted, onChange]);
    return null;
};

/**
 * Renders the full EE `AiAgentsGlobalProvider` (with launcher & watchers) only
 * when `/api/v1/health` reports a valid enterprise license, falling back to
 * `AiAgentsCoreProvider` (state contexts with zero EE network calls) in MIT.
 */
export const EnterpriseAiAgentsWrapper: FC<PropsWithChildren> = ({
    children,
}) => {
    const { health } = useApp();
    const isEnterpriseLicensed =
        health.data !== undefined && health.data.license?.valid !== false;
    const isMitAuthenticated =
        health.data !== undefined &&
        health.data.license?.valid === false &&
        health.data.isAuthenticated === true;
    return isEnterpriseLicensed ? (
        <AiAgentsGlobalProvider>{children}</AiAgentsGlobalProvider>
    ) : (
        <AiAgentsCoreProvider>
            {children}
            {isMitAuthenticated ? <MitGlobalAiLauncher /> : null}
        </AiAgentsCoreProvider>
    );
};
