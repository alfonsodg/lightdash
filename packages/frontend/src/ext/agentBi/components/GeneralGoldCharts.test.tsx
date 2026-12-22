import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';

const capturedProps: Array<Record<string, unknown>> = [];

vi.mock('echarts-for-react', () => ({
    default: (props: Record<string, unknown>) => {
        capturedProps.push(props);
        return <div data-testid="echarts-mock" />;
    },
}));

import {
    SpecialtyHoursBarChart,
    WeeklyStatusBarChart,
} from './DetalladoCharts';
import { GeneralStackedBarChart } from './GeneralGoldCharts';

describe('Agent BI ECharts notMerge guarantee (#21)', () => {
    it('passes notMerge=true so shrinking filtered series never retains stale bars', () => {
        capturedProps.length = 0;
        renderWithProviders(
            <>
                <GeneralStackedBarChart
                    labels={['S60', 'S61']}
                    categories={['Sin clasificar']}
                    values={{ 'Sin clasificar': [239, 379] }}
                    unitLabel="HH"
                />
                <SpecialtyHoursBarChart
                    items={[{ name: 'Sin clasificar', horas: 618 }]}
                />
                <WeeklyStatusBarChart
                    weeks={[{ label: 'S60', horas: 239, status: 'OK' }]}
                />
            </>,
        );
        expect(screen.getAllByTestId('echarts-mock')).toHaveLength(3);
        expect(capturedProps).toHaveLength(3);
        capturedProps.forEach((p) => {
            expect(p.notMerge).toBe(true);
        });
    });
});
