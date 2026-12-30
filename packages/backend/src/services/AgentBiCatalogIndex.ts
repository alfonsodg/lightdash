import {
    syncCatalogIndex,
    type CatalogDimensionInput,
    type CatalogExploreInput,
    type CatalogIndexStore,
    type CatalogMetricInput,
} from '@lightdash/agent-bi';
import { isExploreError, type Explore } from '@lightdash/common';
import type { AgentBiModel } from '../models/AgentBiModel';
import type { ProjectModel } from '../models/ProjectModel/ProjectModel';

const CATALOG_INDEX_TABLE = '"agent_ext"."catalog_index"';

const requireString = (value: unknown, field: string): string => {
    if (typeof value !== 'string') {
        throw new Error(`Invalid ${field} returned from catalog index`);
    }
    return value;
};

const toCatalogExplore = (explore: Explore): CatalogExploreInput => ({
    baseTable: explore.baseTable,
    joinedTables: (explore.joinedTables ?? []).map((join) => {
        const { relationship } = join as { relationship?: unknown };
        const targetTable = explore.tables?.[join.table]?.sqlTable;
        return {
            alias: join.table,
            ...(typeof relationship === 'string' && relationship.length > 0
                ? { relationship }
                : {}),
            sqlOn: join.sqlOn,
            table:
                typeof targetTable === 'string' && targetTable.length > 0
                    ? targetTable
                    : join.table,
            type: join.type ?? null,
        };
    }),
    label: explore.label,
    name: explore.name,
    tags: explore.tags ?? [],
    tables: Object.fromEntries(
        Object.entries(explore.tables ?? {}).map(([tableName, table]) => [
            tableName,
            {
                description: table.description,
                dimensions: Object.fromEntries(
                    Object.entries(table.dimensions ?? {}).map(
                        ([fieldName, dimension]) => {
                            const catalogDimension: CatalogDimensionInput = {
                                description: dimension.description,
                                hidden: dimension.hidden,
                                label: dimension.label,
                                name: fieldName,
                                timeInterval: dimension.timeInterval,
                                type: dimension.type,
                            };
                            return [fieldName, catalogDimension];
                        },
                    ),
                ),
                label: table.label,
                metrics: Object.fromEntries(
                    Object.entries(table.metrics ?? {}).map(
                        ([fieldName, metric]) => {
                            const catalogMetric: CatalogMetricInput = {
                                description: metric.description,
                                hidden: metric.hidden,
                                label: metric.label,
                                name: fieldName,
                                type: metric.type,
                            };
                            return [fieldName, catalogMetric];
                        },
                    ),
                ),
                name: table.name,
            },
        ]),
    ),
});

const createCatalogIndexStore = (
    agentBiModel: AgentBiModel,
    projectUuid: string,
): CatalogIndexStore => ({
    listExisting: async (requestedProjectUuid) => {
        if (requestedProjectUuid !== projectUuid) {
            throw new Error('Catalog index project scope changed during sync');
        }
        const { rows } = await agentBiModel.query(
            `SELECT resource_type AS "resourceType", resource_uuid AS "resourceUuid", content FROM ${CATALOG_INDEX_TABLE} WHERE project_uuid = $1`,
            [projectUuid],
        );
        return rows.map((row) => ({
            content: requireString(row.content, 'content'),
            resourceType: requireString(row.resourceType, 'resource type'),
            resourceUuid: requireString(
                row.resourceUuid,
                'resource identifier',
            ),
        }));
    },
    upsertRows: async (documents) => {
        if (documents.length === 0) return;
        const payload = JSON.stringify(
            documents.map((document) => ({
                content: document.content,
                embedding: document.embedding,
                explore_name: document.exploreName,
                field_kind: document.fieldKind,
                field_name: document.fieldName,
                project_uuid: document.projectUuid,
                resource_type: document.resourceType,
                resource_uuid: document.resourceUuid,
                table_name: document.tableName,
            })),
        );
        await agentBiModel.query(
            `INSERT INTO ${CATALOG_INDEX_TABLE} (project_uuid, resource_type, resource_uuid, content, explore_name, table_name, field_name, field_kind, embedding, document, updated_at)
SELECT item.project_uuid, item.resource_type, item.resource_uuid, item.content, item.explore_name, item.table_name, item.field_name, item.field_kind, item.embedding::text::vector, to_tsvector('simple', item.content), now()
FROM jsonb_to_recordset($1::jsonb) AS item(project_uuid uuid, resource_type text, resource_uuid uuid, content text, explore_name text, table_name text, field_name text, field_kind text, embedding jsonb)
ON CONFLICT (project_uuid, resource_type, resource_uuid) DO UPDATE SET content = EXCLUDED.content, explore_name = EXCLUDED.explore_name, table_name = EXCLUDED.table_name, field_name = EXCLUDED.field_name, field_kind = EXCLUDED.field_kind, embedding = EXCLUDED.embedding, document = EXCLUDED.document, updated_at = EXCLUDED.updated_at`,
            [payload],
        );
    },
    deleteKeys: async (keys) => {
        if (keys.length === 0) return;
        await agentBiModel.query(
            `DELETE FROM ${CATALOG_INDEX_TABLE} AS indexed USING jsonb_to_recordset($2::jsonb) AS requested(resource_type text, resource_uuid uuid) WHERE indexed.project_uuid = $1 AND indexed.resource_type = requested.resource_type AND indexed.resource_uuid = requested.resource_uuid`,
            [
                projectUuid,
                JSON.stringify(
                    keys.map((key) => ({
                        resource_type: key.resourceType,
                        resource_uuid: key.resourceUuid,
                    })),
                ),
            ],
        );
    },
});

export const syncAgentBiCatalogIndex = async ({
    agentBiModel,
    projectModel,
    projectUuid,
}: {
    agentBiModel: AgentBiModel;
    projectModel: Pick<ProjectModel, 'findExploresFromCache'>;
    projectUuid: string;
}): Promise<void> => {
    const cachedExplores = await projectModel.findExploresFromCache(
        projectUuid,
        'uuid',
    );
    const explores = Object.values(cachedExplores).flatMap((explore) =>
        isExploreError(explore) ? [] : [toCatalogExplore(explore)],
    );
    await syncCatalogIndex(
        createCatalogIndexStore(agentBiModel, projectUuid),
        projectUuid,
        explores,
    );
};

export interface AgentBiCatalogSnapshot {
    exploreNames: string[];
    /** Changes whenever the project's compiled explores change. */
    fingerprint: string;
}

// Every compile or refresh rewrites the project's cached_explore rows, and a
// rewritten row gets a new xmin. Counting rows and hashing name:xmin pairs
// detects added, removed and rewritten explores without reading their JSON.
const CACHED_EXPLORE_FINGERPRINT_SQL = `SELECT count(*)::text || ':' || coalesce(md5(string_agg(name || ':' || xmin::text, ',' ORDER BY name)), '') AS fingerprint FROM cached_explore WHERE project_uuid = $1`;

const readCachedExploreFingerprint = async (
    agentBiModel: AgentBiModel,
    projectUuid: string,
): Promise<string | null> => {
    try {
        const { rows } = await agentBiModel.query(
            CACHED_EXPLORE_FINGERPRINT_SQL,
            [projectUuid],
        );
        const fingerprint = rows[0]?.fingerprint;
        return typeof fingerprint === 'string' && fingerprint.length > 0
            ? fingerprint
            : null;
    } catch {
        return null;
    }
};

const listCatalogExploreNames = async (
    agentBiModel: AgentBiModel,
    projectUuid: string,
): Promise<string[]> => {
    const { rows } = await agentBiModel.query(
        'SELECT DISTINCT explore_name FROM agent_ext.catalog_index WHERE project_uuid = $1 AND explore_name <> $2 ORDER BY explore_name',
        [projectUuid, ''],
    );
    return rows
        .map((row) => row.explore_name)
        .filter((name): name is string => typeof name === 'string');
};

const DEFAULT_CATALOG_SYNC_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * Runs the catalog index sync when the compiled explores changed (or after
 * `maxAgeMs` as a safety net) instead of on every visibility check (#29).
 * Concurrent callers for one project share the same sync. When the
 * fingerprint cannot be read, every call syncs, as before.
 */
export const createAgentBiCatalogIndexGate = ({
    agentBiModel,
    maxAgeMs = DEFAULT_CATALOG_SYNC_MAX_AGE_MS,
    now = Date.now,
    projectModel,
}: {
    agentBiModel: AgentBiModel;
    maxAgeMs?: number;
    now?: () => number;
    projectModel: Pick<ProjectModel, 'findExploresFromCache'>;
}) => {
    const synced = new Map<
        string,
        AgentBiCatalogSnapshot & { syncedAt: number }
    >();
    const inFlight = new Map<string, Promise<AgentBiCatalogSnapshot>>();
    let unversionedSyncs = 0;

    const refresh = async (
        projectUuid: string,
    ): Promise<AgentBiCatalogSnapshot> => {
        const fingerprint = await readCachedExploreFingerprint(
            agentBiModel,
            projectUuid,
        );
        const known = synced.get(projectUuid);
        if (
            fingerprint !== null &&
            known !== undefined &&
            known.fingerprint === fingerprint &&
            now() - known.syncedAt < maxAgeMs
        ) {
            return {
                exploreNames: known.exploreNames,
                fingerprint: known.fingerprint,
            };
        }
        await syncAgentBiCatalogIndex({
            agentBiModel,
            projectModel,
            projectUuid,
        });
        const exploreNames = await listCatalogExploreNames(
            agentBiModel,
            projectUuid,
        );
        if (fingerprint === null) {
            synced.delete(projectUuid);
            unversionedSyncs += 1;
            return {
                exploreNames,
                fingerprint: `unversioned:${unversionedSyncs}`,
            };
        }
        synced.set(projectUuid, {
            exploreNames,
            fingerprint,
            syncedAt: now(),
        });
        return { exploreNames, fingerprint };
    };

    return {
        snapshot(projectUuid: string): Promise<AgentBiCatalogSnapshot> {
            const pending = inFlight.get(projectUuid);
            if (pending !== undefined) {
                return pending;
            }
            const run = refresh(projectUuid).finally(() => {
                inFlight.delete(projectUuid);
            });
            inFlight.set(projectUuid, run);
            return run;
        },
    };
};

export type AgentBiCatalogIndexGate = ReturnType<
    typeof createAgentBiCatalogIndexGate
>;
