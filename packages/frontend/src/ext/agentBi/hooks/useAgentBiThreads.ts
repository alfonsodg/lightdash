// Slice 1-Wave1: thread list + CRUD (create, rename, pin, delete).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import {
    createThread,
    deleteThread,
    fetchThreads,
    renameThread,
    setThreadPinned,
} from '../api';

export const useAgentBiThreads = (projectUuid: string) => {
    const queryClient = useQueryClient();
    const invalidate = useCallback(
        () =>
            queryClient.invalidateQueries({
                queryKey: ['agent-bi-threads', projectUuid],
            }),
        [projectUuid, queryClient],
    );
    const query = useQuery({
        enabled: projectUuid.length > 0,
        queryFn: () => fetchThreads(projectUuid),
        queryKey: ['agent-bi-threads', projectUuid],
        staleTime: 30_000,
    });
    const create = useCallback(
        async (title: string) => {
            const created = await createThread(projectUuid, title);
            await invalidate();
            return created;
        },
        [invalidate, projectUuid],
    );
    const rename = useCallback(
        async (threadUuid: string, title: string) => {
            const updated = await renameThread(projectUuid, threadUuid, title);
            await invalidate();
            return updated;
        },
        [invalidate, projectUuid],
    );
    const remove = useCallback(
        async (threadUuid: string) => {
            await deleteThread(projectUuid, threadUuid);
            await invalidate();
        },
        [invalidate, projectUuid],
    );
    const togglePin = useCallback(
        async (threadUuid: string, pinned: boolean) => {
            const updated = await setThreadPinned(
                projectUuid,
                threadUuid,
                pinned,
            );
            await invalidate();
            return updated;
        },
        [invalidate, projectUuid],
    );
    return { ...query, create, remove, rename, togglePin };
};
