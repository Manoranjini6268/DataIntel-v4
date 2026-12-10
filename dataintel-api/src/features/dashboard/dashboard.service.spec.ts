import { inferSpec } from './dashboard.service';

const cols = (...spec: [string, 'number' | 'string' | 'date'][]) => spec.map(([name, type]) => ({ name, type }));

describe('inferSpec', () => {
  it('reads a single-measure bar back from its axis titles', () => {
    const config = { type: 'bar', data: { datasets: [{ label: 'Return rate' }] }, options: { scales: { x: { title: { text: 'Category' } }, y: { title: { text: 'Return rate' } } } } };
    expect(inferSpec({ chartType: 'Bar Chart', config }, cols(['category', 'string'], ['total_orders', 'number'], ['return_rate', 'number']))).toEqual({
      chartType: 'Bar Chart',
      x: 'category',
      y: 'return_rate',
    });
  });

  it('finds the colour column of a series-per-value line', () => {
    const config = {
      type: 'line',
      data: { datasets: [{ label: 'mobile' }, { label: 'web' }] },
      options: { scales: { x: { title: { text: 'Month' } }, y: { title: { text: 'Revenue' } } } },
    };
    expect(inferSpec({ chartType: 'Line Chart', config }, cols(['month', 'date'], ['channel', 'string'], ['revenue', 'number']))).toEqual({
      chartType: 'Line Chart',
      x: 'month',
      y: 'revenue',
      color: 'channel',
    });
  });

  it('keeps one series per measure', () => {
    const config = {
      type: 'line',
      data: { datasets: [{ label: 'Orders' }, { label: 'Revenue' }] },
      options: { scales: { x: { title: { text: 'Month' } }, y: { title: { text: 'Revenue' } } } },
    };
    expect(inferSpec({ chartType: 'Line Chart', config }, cols(['month', 'string'], ['orders', 'number'], ['revenue', 'number']))?.y).toEqual(['orders', 'revenue']);
  });

  it('gives up rather than guess when the titles match nothing', () => {
    const config = { type: 'bar', data: { datasets: [{}] }, options: { scales: { x: { title: { text: 'Something' } }, y: { title: { text: 'Else' } } } } };
    expect(inferSpec({ chartType: 'Bar Chart', config }, cols(['a', 'string'], ['b', 'number']))).toBeUndefined();
  });
});
