// readMixCompareState: MixCompare's product state out of instance.snapshot.state.

import { describe, expect, it } from 'vitest';
import { listFixtures } from '../../../protocol/__tests__/protocolFixtures';
import { parseHubToClientMessage } from '../../../protocol/types';
import { readMixCompareState } from '../state';

const fullSnapshot = listFixtures('valid/hub-to-client').find((f) =>
  f.name.endsWith('instance.snapshot.full.json'),
);

describe('readMixCompareState', () => {
  it('returns fixture state unchanged', () => {
    const snapshot = parseHubToClientMessage(fullSnapshot?.text ?? '');
    if (snapshot?.type !== 'instance.snapshot') throw new Error('snapshot fixture missing');
    expect(readMixCompareState(snapshot.payload.state)).toEqual(snapshot.payload.state);
  });

  it('falls back to empty values for missing or malformed fields', () => {
    expect(readMixCompareState(undefined)).toEqual({
      activeTrackId: '',
      durationSec: 0,
      playlist: [],
    });
    expect(
      readMixCompareState({
        activeTrackId: 5,
        durationSec: '1',
        playlist: [{ id: 'a', title: 'A', durationSec: 1 }, { id: 'b' }, null, 'x'],
      }),
    ).toEqual({
      activeTrackId: '',
      durationSec: 0,
      playlist: [{ id: 'a', title: 'A', durationSec: 1 }],
    });
    expect(readMixCompareState({ playlist: 'nope' }).playlist).toEqual([]);
  });
});
