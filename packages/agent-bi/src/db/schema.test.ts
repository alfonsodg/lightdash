import { describe, expect, it } from 'vitest';
import {
    AGENT_EXT_MIGRATION_VERSION,
    AGENT_EXT_SCHEMA,
    AGENT_EXT_TABLES,
    resolveSchemaName,
} from './schema';

describe('resolveSchemaName', () => {
    it('defaults to the isolated schema', () => {
        expect(resolveSchemaName()).toBe(AGENT_EXT_SCHEMA);
        expect(resolveSchemaName(undefined)).toBe('agent_ext');
    });

    it('accepts safe custom schema names', () => {
        expect(resolveSchemaName('agent_ext')).toBe('agent_ext');
        expect(resolveSchemaName('agent_ext_2')).toBe('agent_ext_2');
    });

    it('rejects unsafe names without echoing them', () => {
        expect(() => resolveSchemaName('public; DROP TABLE x')).toThrow(
            'Invalid agent extension schema name',
        );
        expect(() => resolveSchemaName('Agent-Ext')).toThrow(
            'Invalid agent extension schema name',
        );
    });

    it('pins the expected table set', () => {
        expect(Object.values(AGENT_EXT_TABLES).sort()).toEqual(
            [
                'agent_instruction_versions',
                'agents',
                'audit_logs',
                'catalog_index',
                'eval_prompts',
                'eval_results',
                'eval_runs',
                'evals',
                'external_mcps',
                'knowledge_docs',
                'memories',
                'message_feedback',
                'messages',
                'migrations',
                'org_settings',
                'research_runs',
                'scheduled_summaries',
                'skills',
                'template_favorites',
                'templates',
                'thread_attachments',
                'thread_shares',
                'threads',
                'usage_logs',
                'verified_answers',
                'view_configs',
            ].sort(),
        );
        expect(AGENT_EXT_MIGRATION_VERSION).toBe(
            '0008_agent_ext_wave4_parity_plus',
        );
    });
});
