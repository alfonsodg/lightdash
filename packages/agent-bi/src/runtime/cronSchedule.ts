// Pure 5-field UTC cron expression parser and due evaluator for Wave 4 (#13).

const parseTokenRange = (
    part: string,
    min: number,
    max: number,
): number[] => {
    const [rangePart, stepPart] = part.split('/');
    const step = stepPart ? Number.parseInt(stepPart, 10) : 1;
    if (!Number.isInteger(step) || step <= 0) return [];

    let start = min;
    let end = max;
    if (rangePart !== '*') {
        if (rangePart.includes('-')) {
            const [a, b] = rangePart.split('-').map((v) => Number.parseInt(v, 10));
            if (!Number.isInteger(a) || !Number.isInteger(b)) return [];
            start = Math.max(min, a);
            end = Math.min(max, b);
        } else {
            const single = Number.parseInt(rangePart, 10);
            if (!Number.isInteger(single)) return [];
            if (single < min || single > max) return [];
            return [single];
        }
    }

    const out: number[] = [];
    for (let v = start; v <= end; v += step) {
        out.push(v);
    }
    return out;
};

const parseField = (expr: string, min: number, max: number): Set<number> => {
    const values = new Set<number>();
    for (const raw of expr.split(',')) {
        for (const num of parseTokenRange(raw.trim(), min, max)) {
            values.add(num);
        }
    }
    return values;
};

interface ParsedCron {
    doms: Set<number>;
    dows: Set<number>;
    hours: Set<number>;
    minutes: Set<number>;
    months: Set<number>;
}

const parseCron = (expr: string): ParsedCron | null => {
    const parts = expr.trim().split(/\s+/);
    if (parts.length !== 5) return null;
    const [minExpr, hourExpr, domExpr, monExpr, dowExpr] = parts;
    const minutes = parseField(minExpr, 0, 59);
    const hours = parseField(hourExpr, 0, 23);
    const doms = parseField(domExpr, 1, 31);
    const months = parseField(monExpr, 1, 12);
    const dows = parseField(dowExpr, 0, 6);
    if (
        minutes.size === 0 ||
        hours.size === 0 ||
        doms.size === 0 ||
        months.size === 0 ||
        dows.size === 0
    ) {
        return null;
    }
    return { doms, dows, hours, minutes, months };
};

const matchesDate = (cron: ParsedCron, d: Date): boolean =>
    cron.minutes.has(d.getUTCMinutes()) &&
    cron.hours.has(d.getUTCHours()) &&
    cron.doms.has(d.getUTCDate()) &&
    cron.months.has(d.getUTCMonth() + 1) &&
    cron.dows.has(d.getUTCDay());

/**
 * Evaluates whether a 5-field UTC cron schedule is due at `now`, avoiding
 * duplicate execution within the same minute when `lastRunAt` was already logged.
 */
export function isCronDue(
    cronExpr: string,
    lastRunAt: string | null,
    now: Date = new Date(),
): boolean {
    const parsed = parseCron(cronExpr);
    if (!parsed || !matchesDate(parsed, now)) {
        return false;
    }
    if (lastRunAt) {
        const last = new Date(lastRunAt);
        if (!Number.isNaN(last.getTime())) {
            const sameMinute =
                Math.floor(last.getTime() / 60_000) ===
                Math.floor(now.getTime() / 60_000);
            if (sameMinute) return false;
        }
    }
    return true;
}

/**
 * Computes the next matching UTC minute strictly after `from`. Falls back to
 * `from + 1 hour` when expression cannot be matched within 31 days.
 */
export function computeNextRunAt(
    cronExpr: string,
    from: Date = new Date(),
): Date {
    const parsed = parseCron(cronExpr);
    if (!parsed) {
        return new Date(from.getTime() + 3_600_000);
    }
    const cursor = new Date(Math.floor(from.getTime() / 60_000) * 60_000 + 60_000);
    const maxSteps = 31 * 24 * 60;
    for (let i = 0; i < maxSteps; i += 1) {
        if (matchesDate(parsed, cursor)) {
            return cursor;
        }
        cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
    }
    return new Date(from.getTime() + 3_600_000);
}
