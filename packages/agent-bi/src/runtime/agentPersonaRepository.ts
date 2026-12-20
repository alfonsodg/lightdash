// Multi-agent personas with versioned instructions and per-persona explore scoping.
import { toISOString } from '../db/rowMappers';

export interface PersonaQueryClient {
    query(
        text: string,
        params?: unknown[],
    ): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface AgentPersonaRecord {
    agentUuid: string;
    allowedExplores: string[];
    createdAt: string;
    createdBy: string;
    description: string;
    instructions: string;
    isDefault: boolean;
    name: string;
    organizationUuid: string;
    projectUuid: string;
    slug: string;
    updatedAt: string;
    version: number;
}

export interface AgentInstructionVersionRecord {
    agentUuid: string;
    createdAt: string;
    createdBy: string | null;
    instructions: string;
    version: number;
    versionUuid: string;
}

const PERSONA_COLUMNS =
    'agent_uuid, organization_uuid, project_uuid, slug, name, description, instructions, allowed_explores, is_default, version, created_by, created_at, updated_at';

const VERSION_COLUMNS =
    'version_uuid, agent_uuid, version, instructions, created_by, created_at';

const toStringArray = (value: unknown): string[] =>
    Array.isArray(value)
        ? value.filter((item): item is string => typeof item === 'string')
        : [];

const toPersona = (row: Record<string, unknown>): AgentPersonaRecord => ({
    agentUuid: String(row.agent_uuid ?? ''),
    allowedExplores: toStringArray(row.allowed_explores),
    createdAt: toISOString(row.created_at),
    createdBy: String(row.created_by ?? ''),
    description: typeof row.description === 'string' ? row.description : '',
    instructions: typeof row.instructions === 'string' ? row.instructions : '',
    isDefault: row.is_default === true,
    name: typeof row.name === 'string' ? row.name : '',
    organizationUuid: String(row.organization_uuid ?? ''),
    projectUuid: String(row.project_uuid ?? ''),
    slug: typeof row.slug === 'string' ? row.slug : '',
    updatedAt: toISOString(row.updated_at),
    version: typeof row.version === 'number' ? row.version : 1,
});

const toVersion = (
    row: Record<string, unknown>,
): AgentInstructionVersionRecord => ({
    agentUuid: String(row.agent_uuid ?? ''),
    createdAt: toISOString(row.created_at),
    createdBy: typeof row.created_by === 'string' ? row.created_by : null,
    instructions: typeof row.instructions === 'string' ? row.instructions : '',
    version: typeof row.version === 'number' ? row.version : 1,
    versionUuid: String(row.version_uuid ?? ''),
});

const toSlug = (name: string): string =>
    name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60) || 'agent';

/** Creates a repository for per-project multi-agent personas and versioned instructions. */
export const createAgentPersonaStore = (db: PersonaQueryClient) => ({
    /** Lists all personas configured for a project (default persona first). */
    list: async (projectUuid: string): Promise<AgentPersonaRecord[]> => {
        const { rows } = await db.query(
            `SELECT ${PERSONA_COLUMNS} FROM "agent_ext"."agents" WHERE project_uuid = $1 ORDER BY is_default DESC, name ASC`,
            [projectUuid],
        );
        return rows.map(toPersona);
    },
    /** Loads a single persona scoped to a project. */
    get: async (
        projectUuid: string,
        agentUuid: string,
    ): Promise<AgentPersonaRecord | null> => {
        const { rows } = await db.query(
            `SELECT ${PERSONA_COLUMNS} FROM "agent_ext"."agents" WHERE project_uuid = $1 AND agent_uuid = $2`,
            [projectUuid, agentUuid],
        );
        return rows[0] ? toPersona(rows[0]) : null;
    },
    /** Returns the project default persona if one is marked default. */
    getDefault: async (
        projectUuid: string,
    ): Promise<AgentPersonaRecord | null> => {
        const { rows } = await db.query(
            `SELECT ${PERSONA_COLUMNS} FROM "agent_ext"."agents" WHERE project_uuid = $1 AND is_default = true LIMIT 1`,
            [projectUuid],
        );
        return rows[0] ? toPersona(rows[0]) : null;
    },
    /** Creates a persona and records version 1 in agent_instruction_versions. */
    create: async (input: {
        allowedExplores?: string[];
        createdBy: string;
        description?: string;
        instructions: string;
        isDefault?: boolean;
        name: string;
        organizationUuid: string;
        projectUuid: string;
        slug?: string;
    }): Promise<AgentPersonaRecord> => {
        const name = input.name.trim();
        if (name.length === 0) {
            throw new Error('Persona name cannot be empty.');
        }
        const slug = (input.slug?.trim() || toSlug(name)).slice(0, 60);
        if (input.isDefault) {
            await db.query(
                `UPDATE "agent_ext"."agents" SET is_default = false WHERE project_uuid = $1`,
                [input.projectUuid],
            );
        }
        const { rows } = await db.query(
            `INSERT INTO "agent_ext"."agents" (organization_uuid, project_uuid, slug, name, description, instructions, allowed_explores, is_default, version, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, 1, $9)
             RETURNING ${PERSONA_COLUMNS}`,
            [
                input.organizationUuid,
                input.projectUuid,
                slug,
                name.slice(0, 120),
                (input.description ?? '').trim().slice(0, 500),
                input.instructions.trim().slice(0, 4000),
                JSON.stringify(input.allowedExplores ?? []),
                Boolean(input.isDefault),
                input.createdBy,
            ],
        );
        const created = toPersona(rows[0] ?? {});
        await db.query(
            `INSERT INTO "agent_ext"."agent_instruction_versions" (agent_uuid, version, instructions, created_by) VALUES ($1, 1, $2, $3) ON CONFLICT (agent_uuid, version) DO NOTHING`,
            [created.agentUuid, created.instructions, input.createdBy],
        );
        return created;
    },
    /** Updates persona fields and records a new instruction version snapshot. */
    update: async (input: {
        agentUuid: string;
        allowedExplores?: string[];
        description?: string;
        instructions?: string;
        isDefault?: boolean;
        name?: string;
        projectUuid: string;
        updatedBy: string;
    }): Promise<AgentPersonaRecord | null> => {
        const currentRows = await db.query(
            `SELECT ${PERSONA_COLUMNS} FROM "agent_ext"."agents" WHERE project_uuid = $1 AND agent_uuid = $2`,
            [input.projectUuid, input.agentUuid],
        );
        const currentRow = currentRows.rows[0];
        if (!currentRow) return null;
        const current = toPersona(currentRow);
        const nextInstructions =
            input.instructions !== undefined
                ? input.instructions.trim().slice(0, 4000)
                : current.instructions;
        const instructionsChanged = nextInstructions !== current.instructions;
        const nextVersion = instructionsChanged
            ? current.version + 1
            : current.version;
        if (input.isDefault) {
            await db.query(
                `UPDATE "agent_ext"."agents" SET is_default = false WHERE project_uuid = $1 AND agent_uuid <> $2`,
                [input.projectUuid, input.agentUuid],
            );
        }
        const { rows } = await db.query(
            `UPDATE "agent_ext"."agents"
             SET name = $1, description = $2, instructions = $3, allowed_explores = $4::jsonb, is_default = $5, version = $6, updated_at = now()
             WHERE project_uuid = $7 AND agent_uuid = $8
             RETURNING ${PERSONA_COLUMNS}`,
            [
                (input.name?.trim() || current.name).slice(0, 120),
                (input.description !== undefined
                    ? input.description.trim()
                    : current.description
                ).slice(0, 500),
                nextInstructions,
                JSON.stringify(
                    input.allowedExplores ?? current.allowedExplores,
                ),
                input.isDefault !== undefined
                    ? input.isDefault
                    : current.isDefault,
                nextVersion,
                input.projectUuid,
                input.agentUuid,
            ],
        );
        const updated = toPersona(rows[0] ?? {});
        if (instructionsChanged) {
            await db.query(
                `INSERT INTO "agent_ext"."agent_instruction_versions" (agent_uuid, version, instructions, created_by) VALUES ($1, $2, $3, $4) ON CONFLICT (agent_uuid, version) DO NOTHING`,
                [
                    updated.agentUuid,
                    nextVersion,
                    nextInstructions,
                    input.updatedBy,
                ],
            );
        }
        return updated;
    },
    /** Lists saved instruction version history for a persona. */
    listVersions: async (
        agentUuid: string,
    ): Promise<AgentInstructionVersionRecord[]> => {
        const { rows } = await db.query(
            `SELECT ${VERSION_COLUMNS} FROM "agent_ext"."agent_instruction_versions" WHERE agent_uuid = $1 ORDER BY version DESC`,
            [agentUuid],
        );
        return rows.map(toVersion);
    },
    /** Deletes a persona scoped to a project. */
    remove: async (
        projectUuid: string,
        agentUuid: string,
    ): Promise<boolean> => {
        const { rows } = await db.query(
            `DELETE FROM "agent_ext"."agents" WHERE project_uuid = $1 AND agent_uuid = $2 RETURNING agent_uuid`,
            [projectUuid, agentUuid],
        );
        return rows.length > 0;
    },
});

export type AgentPersonaStore = ReturnType<typeof createAgentPersonaStore>;
