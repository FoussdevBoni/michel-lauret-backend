import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { Types } from 'mongoose';
import { Note } from '../src/models/Note';
import { createModuleSyncService } from '../src/services/createModuleSyncService';

const sync = createModuleSyncService({
  entity: 'note',
  incrementalPages: true,
  model: Note,
  serialize: (item) => ({ id: String(item._id), isDeleted: item.isDeleted }),
  save: async () => {
    throw new Error('Lecture uniquement');
  },
  remove: async () => {
    throw new Error('Lecture uniquement');
  },
});
let filter: any;
let order: any;
let limit: number;
function records(count: number) {
  const documents = Array.from({ length: count }, (_, index) => ({
    _id: new Types.ObjectId(index.toString(16).padStart(24, '0')),
    isDeleted: index === 1,
  }));
  mock.method(Note, 'find', (query: unknown) => {
    filter = query;
    return {
      sort(value: unknown) {
        order = value;
        return {
          limit(value: number) {
            limit = value;
            return Promise.resolve(documents);
          },
        };
      },
    };
  });
}
afterEach(() => mock.restoreAll());

test('notes : fenêtres incrémentales, lots de 500 et conservation des suppressions', async () => {
  records(501);
  const until = '2026-12-09T09:00:00.000Z';
  const since = '2026-12-09T08:00:00.000Z';
  const page = await sync.page({
    incremental: '1',
    since,
    until,
    after: 'ffffffffffffffffffffffff',
  });
  assert.equal(page.items.length, 500);
  assert.equal(page.next, '0000000000000000000001f3');
  assert.equal(page.until, until);
  assert.deepEqual(order, { _id: -1 });
  assert.equal(limit, 501);
  assert.equal(filter.updatedAt.$gte.toISOString(), '2026-12-09T07:59:00.000Z');
  assert.equal(filter.updatedAt.$lte.toISOString(), until);
  assert.equal(String(filter._id.$lt), 'ffffffffffffffffffffffff');
  assert.equal(filter.isDeleted, undefined);
  assert.equal(page.items[1].isDeleted, true);
});

test('la première récupération inclut aussi les anciens documents sans date', async () => {
  records(0);
  const result = await sync.page({ incremental: '1' });
  assert.equal(result.next, null);
  assert.ok(result.until);
  assert.equal(filter.$or[1].updatedAt.$exists, false);
});

test('les anciens clients conservent le protocole de pagination existant', async () => {
  records(101);
  const result = await sync.page({ after: '000000000000000000000001' });
  assert.equal(result.items.length, 100);
  assert.equal(result.until, undefined);
  assert.equal(limit, 101);
  assert.deepEqual(order, { _id: 1 });
  assert.equal(String(filter._id.$gt), '000000000000000000000001');
});

test('les dates incohérentes et les curseurs invalides sont refusés', async () => {
  await assert.rejects(
    sync.page({ incremental: '1', until: '2999-01-01T00:00:00.000Z' }),
  );
  await assert.rejects(
    sync.page({
      incremental: '1',
      since: '2026-12-09T10:00:00.000Z',
      until: '2026-12-09T09:00:00.000Z',
    }),
  );
  await assert.rejects(sync.page({ incremental: '1', after: 'invalid' }));
});
