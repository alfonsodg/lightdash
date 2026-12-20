import { Alert, Modal, ScrollArea, Tabs } from '@mantine/core';
import {
    IconBook,
    IconClock,
    IconFlask,
    IconPlugConnected,
    IconTelescope,
} from '@tabler/icons-react';
import { useState, type FC } from 'react';
import { Wave3EvalsTab } from './Wave3EvalsTab';
import { Wave3MemoryDocsTab } from './Wave3MemoryDocsTab';
import { Wave3ResearchTab } from './Wave3ResearchTab';
import { Wave3SchedulesMcpTab } from './Wave3SchedulesMcpTab';

type Props = {
    onClose: () => void;
    opened: boolean;
    projectUuid: string;
};

/**
 * Tabbed modal exposing Wave 3 (#11) enterprise AI parity capabilities:
 * Evals & LLM-as-Judge, Memories & Knowledge Docs, Deep Research,
 * Scheduled AI Summaries, and Outbound MCP Registry.
 */
export const AgentBiEnterpriseSuiteModal: FC<Props> = ({
    onClose,
    opened,
    projectUuid,
}) => {
    const [activeTab, setActiveTab] = useState<string | null>('evals');
    const [error, setError] = useState<string | null>(null);

    return (
        <Modal
            opened={opened}
            onClose={onClose}
            size="xl"
            title="Suite IA Empresarial (Wave 3)"
        >
            {error ? (
                <Alert
                    color="red"
                    mb="sm"
                    withCloseButton
                    onClose={() => setError(null)}
                >
                    {error}
                </Alert>
            ) : null}

            <Tabs value={activeTab} onChange={setActiveTab}>
                <Tabs.List>
                    <Tabs.Tab
                        value="evals"
                        leftSection={<IconFlask size={14} />}
                    >
                        Evals & Judge
                    </Tabs.Tab>
                    <Tabs.Tab
                        value="memory"
                        leftSection={<IconBook size={14} />}
                    >
                        Memoria y Docs
                    </Tabs.Tab>
                    <Tabs.Tab
                        value="research"
                        leftSection={<IconTelescope size={14} />}
                    >
                        Deep Research
                    </Tabs.Tab>
                    <Tabs.Tab
                        value="schedules"
                        leftSection={<IconClock size={14} />}
                    >
                        Resúmenes
                    </Tabs.Tab>
                    <Tabs.Tab
                        value="mcp"
                        leftSection={<IconPlugConnected size={14} />}
                    >
                        MCP Externo
                    </Tabs.Tab>
                </Tabs.List>

                <ScrollArea h={420}>
                    <Tabs.Panel value="evals">
                        <Wave3EvalsTab
                            projectUuid={projectUuid}
                            onError={setError}
                        />
                    </Tabs.Panel>
                    <Tabs.Panel value="memory">
                        <Wave3MemoryDocsTab
                            projectUuid={projectUuid}
                            onError={setError}
                        />
                    </Tabs.Panel>
                    <Tabs.Panel value="research">
                        <Wave3ResearchTab
                            projectUuid={projectUuid}
                            onError={setError}
                        />
                    </Tabs.Panel>
                    <Tabs.Panel value="schedules">
                        <Wave3SchedulesMcpTab
                            mode="schedules"
                            projectUuid={projectUuid}
                            onError={setError}
                        />
                    </Tabs.Panel>
                    <Tabs.Panel value="mcp">
                        <Wave3SchedulesMcpTab
                            mode="mcp"
                            projectUuid={projectUuid}
                            onError={setError}
                        />
                    </Tabs.Panel>
                </ScrollArea>
            </Tabs>
        </Modal>
    );
};
