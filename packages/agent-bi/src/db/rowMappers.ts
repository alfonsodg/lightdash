/** Converts a database timestamp column value to an ISO-8601 string. */
export const toISOString = (value: unknown): string => {
    if (value instanceof Date) {
        return value.toISOString();
    }
    return String(value ?? '');
};

/** Converts an optional database timestamp column value to ISO-8601 or null. */
export const toNullableISOString = (value: unknown): string | null => {
    if (value === null || value === undefined) {
        return null;
    }
    return toISOString(value);
};
