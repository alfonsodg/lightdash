import { useEffect, type FC } from 'react';
import { useAiAgentButtonVisibility } from '../../ee/features/aiCopilot/hooks/useAiAgentsButtonVisibility';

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
