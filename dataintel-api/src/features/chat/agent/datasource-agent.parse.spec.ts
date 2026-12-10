jest.mock('@mastra/core/agent', () => ({ Agent: class {} }));
jest.mock('@mastra/core/request-context', () => ({ RequestContext: class {} }));
jest.mock('@mastra/core/tools', () => ({ createTool: (options: unknown) => options }));

import { parseResponse } from './datasource-agent.service';

describe('parseResponse', () => {
  it('reads the JSON contract', () => {
    const { response, complete } = parseResponse('{"message":"**42** orders","tables":[{"resultId":"r1"}]}');
    expect(complete).toBe(true);
    expect(response.message).toBe('**42** orders');
    expect(response.tables).toEqual([{ resultId: 'r1' }]);
  });

  it('digs the object out of a fence', () => {
    expect(parseResponse('```json\n{"message":"hi"}\n```').response.message).toBe('hi');
  });

  it('keeps a prose answer as the message', () => {
    expect(parseResponse('There are no orders yet.').response.message).toBe('There are no orders yet.');
  });

  it('salvages the message of a cut-off object', () => {
    const { response, complete } = parseResponse('{"message":"Revenue rose.","charts":[{"resultId":"r1","chartT');
    expect(complete).toBe(true);
    expect(response.message).toBe('Revenue rose.');
  });

  it('refuses an object cut inside its message', () => {
    expect(parseResponse('{"message":"Revenue ro').complete).toBe(false);
  });
});
