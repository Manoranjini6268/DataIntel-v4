import { Cell, fitTo, place, settle } from './dashboard-grid';

const cell = (id: number, x: number, y: number, w: number, h: number): Cell => ({ id, x, y, w, h });

describe('dashboard grid', () => {
  it('drops a chart into the empty space beside another', () => {
    const layout = [cell(1, 0, 0, 6, 5), cell(2, 0, 5, 6, 5)];
    const moved = place(layout, cell(2, 6, 0, 6, 5));
    expect(moved.find((c) => c.id === 2)).toEqual(cell(2, 6, 0, 6, 5));
    expect(moved.find((c) => c.id === 1)).toEqual(cell(1, 0, 0, 6, 5));
  });

  it('pushes overlapped charts down instead of overlapping', () => {
    const layout = [cell(1, 0, 0, 6, 5), cell(2, 6, 0, 6, 5)];
    const moved = place(layout, cell(2, 3, 0, 6, 5));
    expect(moved.find((c) => c.id === 2)).toEqual(cell(2, 3, 0, 6, 5));
    expect(moved.find((c) => c.id === 1)).toEqual(cell(1, 0, 5, 6, 5));
  });

  it('leaves charts where they are, gaps included', () => {
    expect(settle([cell(1, 0, 4, 6, 5), cell(2, 6, 9, 6, 3)])).toEqual([cell(1, 0, 4, 6, 5), cell(2, 6, 9, 6, 3)]);
  });

  it('keeps a chart dropped below everything exactly there', () => {
    const layout = [cell(1, 0, 0, 6, 5), cell(2, 6, 0, 6, 5)];
    expect(place(layout, cell(2, 3, 12, 6, 5)).find((c) => c.id === 2)).toEqual(cell(2, 3, 12, 6, 5));
  });

  it('does not lift charts into the space a moved chart leaves', () => {
    const layout = [cell(1, 0, 0, 12, 4), cell(2, 0, 4, 6, 5)];
    expect(place(layout, cell(1, 0, 20, 12, 4)).find((c) => c.id === 2)).toEqual(cell(2, 0, 4, 6, 5));
  });

  it('keeps a growing chart from covering its neighbour', () => {
    const layout = [cell(1, 0, 0, 6, 5), cell(2, 6, 0, 6, 5)];
    const grown = place(layout, cell(1, 0, 0, 9, 5));
    expect(grown.find((c) => c.id === 2)!.y).toBe(5);
  });

  it('stacks charts in reading order on one column', () => {
    const layout = [cell(1, 6, 0, 6, 4), cell(2, 0, 0, 6, 5), cell(3, 0, 5, 12, 3)];
    expect(fitTo(layout, 1).map((c) => [c.id, c.y])).toEqual([[2, 0], [1, 5], [3, 9]]);
  });
});
