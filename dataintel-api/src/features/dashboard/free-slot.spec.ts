import { slotForNew } from './free-slot';

const at = (x: number, y: number, width = 6, height = 5) => ({ x, y, width, height });

describe('slotForNew', () => {
  it('starts an empty board at the top left', () => expect(slotForNew([], 6)).toEqual({ x: 0, y: 0 }));
  it('goes beside a lone chart', () => expect(slotForNew([at(0, 0)], 6)).toEqual({ x: 6, y: 0 }));
  it('starts a new row when the last one is full', () => expect(slotForNew([at(0, 0), at(6, 0)], 6)).toEqual({ x: 0, y: 5 }));
  it('starts a new row when what is left is too narrow', () => expect(slotForNew([at(0, 0, 8)], 6)).toEqual({ x: 0, y: 5 }));
  it('never lands on a tall chart that reaches into the last row', () => {
    const charts = [at(6, 0, 6, 10), at(0, 0), at(0, 5)];
    expect(slotForNew(charts, 6)).toEqual({ x: 0, y: 10 });
  });
  it('leaves a gap higher up alone', () => expect(slotForNew([at(6, 0), at(0, 5)], 6)).toEqual({ x: 6, y: 5 }));
});
