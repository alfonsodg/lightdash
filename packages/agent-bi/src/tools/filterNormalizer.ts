import { randomUUID } from 'node:crypto';

const OPERATOR_ALIAS_GROUPS: ReadonlyArray<
    readonly [string, readonly string[]]
> = [
    ['equals', ['=', 'eq', 'equals', 'in']],
    ['notEquals', ['!=', '<>', 'neq', 'notequals', 'not_equals']],
    ['greaterThan', ['>', 'gt', 'greaterthan', 'greater_than']],
    [
        'greaterThanOrEqual',
        ['>=', 'gte', 'greaterthanorequal', 'greater_than_or_equal'],
    ],
    ['lessThan', ['<', 'lt', 'lessthan', 'less_than']],
    ['lessThanOrEqual', ['<=', 'lte', 'lessthanorequal', 'less_than_or_equal']],
    ['include', ['contains', 'like', 'include']],
    [
        'doesNotInclude',
        [
            'notcontains',
            'not_contains',
            'notinclude',
            'not_include',
            'doesnotinclude',
            'does_not_include',
        ],
    ],
    ['startsWith', ['startswith', 'starts_with']],
    ['endsWith', ['endswith', 'ends_with']],
    ['inBetween', ['between', 'inbetween', 'in_between']],
    [
        'notInBetween',
        ['notbetween', 'not_between', 'notinbetween', 'not_in_between'],
    ],
    ['isNull', ['isnull', 'is_null', 'null']],
    ['notNull', ['notnull', 'not_null']],
    ['inThePast', ['inthepast', 'in_the_past']],
    ['notInThePast', ['notinthepast', 'not_in_the_past']],
    ['inTheNext', ['inthenext', 'in_the_next']],
    ['inTheCurrent', ['inthecurrent', 'in_the_current']],
    ['notInTheCurrent', ['notinthecurrent', 'not_in_the_current']],
    ['inPeriodToDate', ['inperiodtodate', 'in_period_to_date']],
];

const OPERATOR_ALIASES: Record<string, string> = Object.fromEntries(
    OPERATOR_ALIAS_GROUPS.flatMap(([canonical, aliases]) =>
        aliases.map((alias) => [alias, canonical] as const),
    ),
);

const AST_SECTION_KEYS = [
    'dimensions',
    'metrics',
    'tableCalculations',
] as const;

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const normalizeFilterOperator = (raw: string): string => {
    const trimmed = raw.trim();
    return OPERATOR_ALIASES[trimmed.toLowerCase()] ?? trimmed;
};

interface NormalizedRule {
    disabled?: boolean;
    id: string;
    includeNull?: boolean;
    operator: string;
    required?: boolean;
    settings?: unknown;
    target: { fieldId: string };
    values?: unknown[];
}

const buildRule = (
    fieldId: string,
    operator: string,
    values: unknown[] | undefined,
    extras?: Record<string, unknown>,
): NormalizedRule => {
    const id =
        typeof extras?.id === 'string' && extras.id.trim().length > 0
            ? extras.id
            : randomUUID();
    return {
        id,
        operator,
        target: { fieldId },
        ...(values !== undefined ? { values } : {}),
        ...(extras?.settings !== undefined
            ? { settings: extras.settings }
            : {}),
        ...(typeof extras?.required === 'boolean'
            ? { required: extras.required }
            : {}),
        ...(typeof extras?.disabled === 'boolean'
            ? { disabled: extras.disabled }
            : {}),
        ...(typeof extras?.includeNull === 'boolean'
            ? { includeNull: extras.includeNull }
            : {}),
    };
};

const extractValues = (
    obj: Record<string, unknown>,
    operator: string,
): unknown[] | undefined => {
    if (Array.isArray(obj.values)) return obj.values;
    if (obj.value !== undefined) {
        return Array.isArray(obj.value) ? obj.value : [obj.value];
    }
    return operator === 'isNull' || operator === 'notNull' ? undefined : [];
};

const normalizeRuleItem = (
    item: Record<string, unknown>,
): NormalizedRule | null => {
    const targetObj = isPlainRecord(item.target) ? item.target : null;
    let rawFieldId: string | null = null;
    if (typeof targetObj?.fieldId === 'string') {
        rawFieldId = targetObj.fieldId;
    } else if (typeof item.fieldId === 'string') {
        rawFieldId = item.fieldId;
    }
    if (!rawFieldId || rawFieldId.trim().length === 0) {
        return null;
    }
    const operator =
        typeof item.operator === 'string' && item.operator.trim().length > 0
            ? normalizeFilterOperator(item.operator)
            : 'equals';
    return buildRule(
        rawFieldId.trim(),
        operator,
        extractValues(item, operator),
        item,
    );
};

const normalizeFilterGroup = (
    group: Record<string, unknown>,
): Record<string, unknown> => {
    const id =
        typeof group.id === 'string' && group.id.trim().length > 0
            ? group.id
            : randomUUID();
    const logic: 'and' | 'or' = Array.isArray(group.or) ? 'or' : 'and';
    let rawItems: unknown[] = [];
    if (Array.isArray(group.or)) {
        rawItems = group.or;
    } else if (Array.isArray(group.and)) {
        rawItems = group.and;
    } else if (Array.isArray(group.rules)) {
        rawItems = group.rules;
    }
    const normalizedItems: unknown[] = [];
    for (const entry of rawItems) {
        if (isPlainRecord(entry)) {
            if (
                Array.isArray(entry.and) ||
                Array.isArray(entry.or) ||
                Array.isArray(entry.rules)
            ) {
                normalizedItems.push(normalizeFilterGroup(entry));
            } else {
                const rule = normalizeRuleItem(entry);
                if (rule !== null) normalizedItems.push(rule);
            }
        }
    }
    return { id, [logic]: normalizedItems };
};

const resolveNullOperator = (op: string, val: unknown): string => {
    if (val !== false) return op;
    return op === 'isNull' ? 'notNull' : 'isNull';
};

const rulesFromFlatEntry = (
    fieldId: string,
    rawValue: unknown,
): NormalizedRule[] => {
    if (rawValue === undefined) return [];
    if (rawValue === null) return [buildRule(fieldId, 'isNull', undefined)];
    if (Array.isArray(rawValue))
        return [buildRule(fieldId, 'equals', rawValue)];
    if (isPlainRecord(rawValue)) {
        if (typeof rawValue.operator === 'string') {
            const op = normalizeFilterOperator(rawValue.operator);
            return [
                buildRule(fieldId, op, extractValues(rawValue, op), rawValue),
            ];
        }
        const opRules: NormalizedRule[] = [];
        for (const [key, val] of Object.entries(rawValue)) {
            if (
                key.trim().toLowerCase() in OPERATOR_ALIASES &&
                val !== undefined
            ) {
                const op = normalizeFilterOperator(key);
                if (op === 'isNull' || op === 'notNull') {
                    opRules.push(
                        buildRule(
                            fieldId,
                            resolveNullOperator(op, val),
                            undefined,
                        ),
                    );
                } else {
                    opRules.push(
                        buildRule(
                            fieldId,
                            op,
                            Array.isArray(val) ? val : [val],
                        ),
                    );
                }
            }
        }
        if (opRules.length > 0) return opRules;
    }
    return [buildRule(fieldId, 'equals', [rawValue])];
};

const ruleTargetsOnlyMetrics = (
    item: unknown,
    metricSet: ReadonlySet<string>,
): boolean => {
    if (!isPlainRecord(item)) return false;
    if (isPlainRecord(item.target) && typeof item.target.fieldId === 'string') {
        return metricSet.has(item.target.fieldId);
    }
    if (typeof item.fieldId === 'string') return metricSet.has(item.fieldId);
    let children: unknown[] | null = null;
    if (Array.isArray(item.and)) {
        children = item.and;
    } else if (Array.isArray(item.or)) {
        children = item.or;
    }
    return (
        children !== null &&
        children.length > 0 &&
        children.every((child) => ruleTargetsOnlyMetrics(child, metricSet))
    );
};

/**
 * Normalizes LLM-supplied filter payloads (flat field maps, operator shortcuts,
 * single rules, rule arrays, or Lightdash V2 ASTs) into a canonical V2 Filters
 * AST with `id` on every group and rule.
 */
export const normalizeV2Filters = (
    rawFilters: Record<string, unknown> | undefined,
    metricIds?: ReadonlySet<string> | ReadonlyArray<string>,
): Record<string, unknown> => {
    if (!rawFilters || !isPlainRecord(rawFilters)) return {};
    const entries = Object.entries(rawFilters);
    if (entries.length === 0) return {};

    const metricSet =
        metricIds instanceof Set ? metricIds : new Set<string>(metricIds ?? []);
    const astSet = new Set<string>(AST_SECTION_KEYS);
    if (
        entries.some(([k]) => astSet.has(k)) &&
        entries.every(([k]) => astSet.has(k))
    ) {
        const out: Record<string, unknown> = {};
        for (const key of AST_SECTION_KEYS) {
            const section = rawFilters[key];
            if (isPlainRecord(section))
                out[key] = normalizeFilterGroup(section);
        }
        return out;
    }

    const dimensionItems: unknown[] = [];
    const metricItems: unknown[] = [];

    if (typeof rawFilters.fieldId === 'string') {
        const single = normalizeRuleItem(rawFilters);
        if (single !== null) {
            (metricSet.has(single.target.fieldId)
                ? metricItems
                : dimensionItems
            ).push(single);
        }
    } else if (Array.isArray(rawFilters.or)) {
        const normalizedGroup = normalizeFilterGroup(rawFilters);
        const items = normalizedGroup.or as unknown[];
        if (items.length === 0) return {};
        return metricSet.size > 0 &&
            items.every((item) => ruleTargetsOnlyMetrics(item, metricSet))
            ? { metrics: normalizedGroup }
            : { dimensions: normalizedGroup };
    } else if (
        Array.isArray(rawFilters.and) ||
        Array.isArray(rawFilters.rules)
    ) {
        const normalizedGroup = normalizeFilterGroup(rawFilters);
        for (const item of (normalizedGroup.and as unknown[]) ?? []) {
            (metricSet.size > 0 && ruleTargetsOnlyMetrics(item, metricSet)
                ? metricItems
                : dimensionItems
            ).push(item);
        }
    } else {
        for (const [fieldId, val] of entries) {
            const rules = rulesFromFlatEntry(fieldId, val);
            (metricSet.has(fieldId) ? metricItems : dimensionItems).push(
                ...rules,
            );
        }
    }

    return {
        ...(dimensionItems.length > 0
            ? { dimensions: { and: dimensionItems, id: randomUUID() } }
            : {}),
        ...(metricItems.length > 0
            ? { metrics: { and: metricItems, id: randomUUID() } }
            : {}),
    };
};

/**
 * Normalizes V2 sort entries so every item specifies a boolean `descending`.
 */
export const normalizeV2Sorts = (
    rawSorts?: ReadonlyArray<{ descending?: boolean | null; fieldId: string }>,
): Array<{ descending: boolean; fieldId: string }> =>
    (rawSorts ?? []).map((sort) => ({
        descending: Boolean(sort.descending ?? false),
        fieldId: sort.fieldId,
    }));
