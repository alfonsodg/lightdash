// Project-scoped persistence for Agent BI view configs, custom templates,
// and user template favorites stored in agent_ext PostgreSQL tables.
import { toISOString } from '../db/rowMappers';

export interface ViewConfigQueryClient {
    query(
        text: string,
        params?: unknown[],
    ): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface ViewConfigRecord {
    configJson: unknown;
    configUuid: string;
    organizationUuid: string;
    projectUuid: string;
    scope: string;
    updatedAt: string;
    updatedBy: string | null;
}

export type TemplateVisibility = 'personal' | 'project';

export interface SavedTemplateRecord {
    badge: string;
    category: 'org' | 'area' | 'mine';
    createdAt: string;
    createdBy: string;
    description: string;
    organizationUuid: string;
    projectUuid: string;
    specJson: unknown;
    tags: string[];
    templateUuid: string;
    title: string;
    updatedAt: string;
    visibility: TemplateVisibility;
}

export type ViewConfigStoreErrorCode =
    | 'FORBIDDEN'
    | 'INVALID_INPUT'
    | 'NOT_FOUND';

export class ViewConfigStoreError extends Error {
    readonly code: ViewConfigStoreErrorCode;

    constructor(code: ViewConfigStoreErrorCode, message: string) {
        super(message);
        this.code = code;
        this.name = 'ViewConfigStoreError';
    }
}

const UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SCOPE_PATTERN = /^[a-z0-9_-]{1,64}$/;

const assertUuid = (name: string, value: string): void => {
    if (!UUID_PATTERN.test(value)) {
        throw new ViewConfigStoreError(
            'INVALID_INPUT',
            `${name} must be a valid UUID.`,
        );
    }
};

const assertScope = (scope: string): string => {
    const trimmed = scope.trim().toLowerCase();
    if (!SCOPE_PATTERN.test(trimmed)) {
        throw new ViewConfigStoreError(
            'INVALID_INPUT',
            'Scope must match /^[a-z0-9_-]{1,64}$/.',
        );
    }
    return trimmed;
};

const toViewConfigRecord = (row: Record<string, unknown>): ViewConfigRecord => ({
    configJson: row.config_json ?? {},
    configUuid: String(row.config_uuid ?? ''),
    organizationUuid: String(row.organization_uuid ?? ''),
    projectUuid: String(row.project_uuid ?? ''),
    scope: String(row.scope ?? ''),
    updatedAt: toISOString(row.updated_at),
    updatedBy: typeof row.updated_by === 'string' ? row.updated_by : null,
});

const toTemplateRecord = (
    row: Record<string, unknown>,
): SavedTemplateRecord => {
    const rawCat = String(row.category ?? 'mine');
    const category: 'org' | 'area' | 'mine' =
        rawCat === 'org' || rawCat === 'area' ? rawCat : 'mine';
    const visibility: TemplateVisibility =
        row.visibility === 'project' ? 'project' : 'personal';
    const rawTags = Array.isArray(row.tags)
        ? row.tags.filter((t): t is string => typeof t === 'string')
        : [];
    return {
        badge: typeof row.badge === 'string' ? row.badge : 'Personal',
        category,
        createdAt: toISOString(row.created_at),
        createdBy: String(row.created_by ?? ''),
        description: typeof row.description === 'string' ? row.description : '',
        organizationUuid: String(row.organization_uuid ?? ''),
        projectUuid: String(row.project_uuid ?? ''),
        specJson: row.spec_json ?? {},
        tags: rawTags,
        templateUuid: String(row.template_uuid ?? ''),
        title: typeof row.title === 'string' ? row.title : '',
        updatedAt: toISOString(row.updated_at),
        visibility,
    };
};

const VIEW_CONFIG_COLUMNS =
    'config_uuid, organization_uuid, project_uuid, scope, config_json, updated_by, updated_at';
const TEMPLATE_COLUMNS =
    'template_uuid, organization_uuid, project_uuid, created_by, visibility, title, category, badge, description, tags, spec_json, created_at, updated_at';

/** Creates a typed PostgreSQL repository for agent_ext view configs, templates, and favorites. */
export const createViewConfigStore = (db: ViewConfigQueryClient) => ({
    getViewConfig: async (
        projectUuid: string,
        scope: string,
    ): Promise<ViewConfigRecord | null> => {
        assertUuid('projectUuid', projectUuid);
        const normalizedScope = assertScope(scope);
        const { rows } = await db.query(
            `SELECT ${VIEW_CONFIG_COLUMNS} FROM "agent_ext"."view_configs" WHERE project_uuid = $1 AND scope = $2`,
            [projectUuid, normalizedScope],
        );
        return rows[0] ? toViewConfigRecord(rows[0]) : null;
    },

    upsertViewConfig: async (input: {
        configJson: unknown;
        organizationUuid: string;
        projectUuid: string;
        scope: string;
        updatedBy: string;
    }): Promise<ViewConfigRecord> => {
        assertUuid('organizationUuid', input.organizationUuid);
        assertUuid('projectUuid', input.projectUuid);
        assertUuid('updatedBy', input.updatedBy);
        const normalizedScope = assertScope(input.scope);
        const { rows } = await db.query(
            `INSERT INTO "agent_ext"."view_configs" (organization_uuid, project_uuid, scope, config_json, updated_by)
             VALUES ($1, $2, $3, $4::jsonb, $5)
             ON CONFLICT (project_uuid, scope)
             DO UPDATE SET config_json = EXCLUDED.config_json, updated_by = EXCLUDED.updated_by, updated_at = now()
             RETURNING ${VIEW_CONFIG_COLUMNS}`,
            [
                input.organizationUuid,
                input.projectUuid,
                normalizedScope,
                JSON.stringify(input.configJson ?? {}),
                input.updatedBy,
            ],
        );
        if (!rows[0]) {
            throw new ViewConfigStoreError(
                'NOT_FOUND',
                'Failed to persist view configuration.',
            );
        }
        return toViewConfigRecord(rows[0]);
    },

    deleteViewConfig: async (
        projectUuid: string,
        scope: string,
    ): Promise<boolean> => {
        assertUuid('projectUuid', projectUuid);
        const normalizedScope = assertScope(scope);
        const { rows } = await db.query(
            `DELETE FROM "agent_ext"."view_configs" WHERE project_uuid = $1 AND scope = $2 RETURNING config_uuid`,
            [projectUuid, normalizedScope],
        );
        return rows.length > 0;
    },

    listTemplates: async (
        projectUuid: string,
        userUuid: string,
    ): Promise<SavedTemplateRecord[]> => {
        assertUuid('projectUuid', projectUuid);
        assertUuid('userUuid', userUuid);
        const { rows } = await db.query(
            `SELECT ${TEMPLATE_COLUMNS} FROM "agent_ext"."templates"
             WHERE project_uuid = $1 AND (visibility = 'project' OR created_by = $2)
             ORDER BY created_at DESC`,
            [projectUuid, userUuid],
        );
        return rows.map(toTemplateRecord);
    },

    createTemplate: async (input: {
        badge?: string;
        category?: 'org' | 'area' | 'mine';
        createdBy: string;
        description?: string;
        organizationUuid: string;
        projectUuid: string;
        specJson: unknown;
        tags?: string[];
        title: string;
        visibility?: TemplateVisibility;
    }): Promise<SavedTemplateRecord> => {
        assertUuid('organizationUuid', input.organizationUuid);
        assertUuid('projectUuid', input.projectUuid);
        assertUuid('createdBy', input.createdBy);
        const title = input.title.trim();
        if (title.length === 0 || title.length > 200) {
            throw new ViewConfigStoreError(
                'INVALID_INPUT',
                'Template title must be between 1 and 200 characters.',
            );
        }
        const visibility: TemplateVisibility =
            input.visibility === 'project' ? 'project' : 'personal';
        const { rows } = await db.query(
            `INSERT INTO "agent_ext"."templates"
             (organization_uuid, project_uuid, created_by, visibility, title, category, badge, description, tags, spec_json)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb)
             RETURNING ${TEMPLATE_COLUMNS}`,
            [
                input.organizationUuid,
                input.projectUuid,
                input.createdBy,
                visibility,
                title,
                input.category ?? 'mine',
                input.badge ?? 'Personal',
                input.description ?? '',
                JSON.stringify(input.tags ?? []),
                JSON.stringify(input.specJson ?? {}),
            ],
        );
        if (!rows[0]) {
            throw new ViewConfigStoreError(
                'NOT_FOUND',
                'Failed to create template.',
            );
        }
        return toTemplateRecord(rows[0]);
    },

    deleteTemplate: async (input: {
        canManageProject: boolean;
        projectUuid: string;
        templateUuid: string;
        userUuid: string;
    }): Promise<boolean> => {
        assertUuid('projectUuid', input.projectUuid);
        assertUuid('templateUuid', input.templateUuid);
        assertUuid('userUuid', input.userUuid);
        const existing = await db.query(
            `SELECT created_by, visibility FROM "agent_ext"."templates" WHERE template_uuid = $1 AND project_uuid = $2`,
            [input.templateUuid, input.projectUuid],
        );
        if (!existing.rows[0]) {
            throw new ViewConfigStoreError('NOT_FOUND', 'Template not found.');
        }
        const isOwner = existing.rows[0].created_by === input.userUuid;
        if (!isOwner && !input.canManageProject) {
            throw new ViewConfigStoreError(
                'FORBIDDEN',
                'You do not have permission to delete this template.',
            );
        }
        const { rows } = await db.query(
            `DELETE FROM "agent_ext"."templates" WHERE template_uuid = $1 AND project_uuid = $2 RETURNING template_uuid`,
            [input.templateUuid, input.projectUuid],
        );
        return rows.length > 0;
    },

    listFavorites: async (
        projectUuid: string,
        userUuid: string,
    ): Promise<string[]> => {
        assertUuid('projectUuid', projectUuid);
        assertUuid('userUuid', userUuid);
        const { rows } = await db.query(
            `SELECT template_id FROM "agent_ext"."template_favorites"
             WHERE project_uuid = $1 AND user_uuid = $2
             ORDER BY created_at DESC`,
            [projectUuid, userUuid],
        );
        return rows
            .map((r) => String(r.template_id ?? '').trim())
            .filter((id) => id.length > 0);
    },

    setFavorite: async (
        projectUuid: string,
        userUuid: string,
        templateId: string,
        favorite: boolean,
    ): Promise<void> => {
        assertUuid('projectUuid', projectUuid);
        assertUuid('userUuid', userUuid);
        const cleanId = templateId.trim();
        if (cleanId.length === 0 || cleanId.length > 128) {
            throw new ViewConfigStoreError(
                'INVALID_INPUT',
                'Template ID must be between 1 and 128 characters.',
            );
        }
        if (favorite) {
            await db.query(
                `INSERT INTO "agent_ext"."template_favorites" (user_uuid, project_uuid, template_id)
                 VALUES ($1, $2, $3) ON CONFLICT (user_uuid, project_uuid, template_id) DO NOTHING`,
                [userUuid, projectUuid, cleanId],
            );
        } else {
            await db.query(
                `DELETE FROM "agent_ext"."template_favorites" WHERE user_uuid = $1 AND project_uuid = $2 AND template_id = $3`,
                [userUuid, projectUuid, cleanId],
            );
        }
    },
});

export type ViewConfigStore = ReturnType<typeof createViewConfigStore>;
