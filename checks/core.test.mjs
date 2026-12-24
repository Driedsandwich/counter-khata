// Run with: node --test checks/core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { KhataStore, agentHandlers } from '../khata-core.js';

const memory = () => {
  const map = new Map();
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => { map.set(key, value); } };
};
const ids = store => store.state.entries.map(e => e.id);

test('two open tabs keep each other’s entries', () => {
  const storage = memory();
  const first = new KhataStore(storage), second = new KhataStore(storage);
  const a = first.addCredit({ customerId: 'c1', amount: 100 });
  const b = second.addCredit({ customerId: 'c1', amount: 30 });
  const reopened = new KhataStore(storage);
  assert.ok(ids(reopened).includes(a.id) && ids(reopened).includes(b.id));
  assert.equal(reopened.balance('c1'), 250 + 130);
});

test('undo, cancel and UPI results in one tab keep what the other tab saved', () => {
  const storage = memory();
  const first = new KhataStore(storage), second = new KhataStore(storage);
  const mine = first.addCredit({ customerId: 'c2', amount: 10 });
  const held = second.holdPendingUpi({ customerId: 'c3', amount: 40 });
  assert.equal(first.undo(), true);
  assert.ok(ids(second.constructor === KhataStore ? new KhataStore(storage) : second).includes(held.id));
  first.resolvePendingUpi({ entryId: held.id, arrived: true });
  second.voidEntry('e4');
  const last = new KhataStore(storage);
  assert.equal(ids(last).includes(mine.id), false);
  assert.equal(last.pendingTotal('c3'), 0);
  assert.equal(last.balance('c3'), 0);
});

test('a write that storage refuses does not lose the open tab’s entries', () => {
  const storage = memory();
  const store = new KhataStore(storage);
  store.addCredit({ customerId: 'c1', amount: 5 });
  storage.setItem = () => { throw new Error('quota'); };
  store.addCredit({ customerId: 'c1', amount: 7 });
  store.addCredit({ customerId: 'c1', amount: 8 });
  assert.equal(store.balance('c1'), 250 + 20);
});

test('held UPI needs an amount above zero, like credit and payment', () => {
  const store = new KhataStore(null);
  const call = agentHandlers(store);
  for (const amount of [0, -100, undefined, NaN, Infinity, 'abc', '', null, [5]]) {
    for (const name of ['hold_pending_upi', 'add_credit', 'record_payment']) {
      assert.throws(() => call[name]({ customerId: 'c1', amount }), /Amount/, `${name} ${String(amount)}`);
    }
  }
  assert.equal(store.balance('c1'), 250);
});

test('an amount sent as text is stored as a number', () => {
  const store = new KhataStore(null);
  const call = agentHandlers(store);
  call.add_credit({ customerId: 'c1', amount: '250' });
  call.hold_pending_upi({ customerId: 'c1', amount: '100' });
  call.record_payment({ customerId: 'c1', amount: '50' });
  assert.equal(call.get_balance({ customerId: 'c1' }).balance, 250 + 300);
});

test('a held UPI cancelled in one tab cannot be settled in the other', () => {
  const storage = memory();
  const first = new KhataStore(storage);
  const held = first.holdPendingUpi({ customerId: 'c1', amount: 100 });
  const second = new KhataStore(storage);
  first.voidEntry(held.id);
  assert.throws(() => second.resolvePendingUpi({ entryId: held.id, arrived: true }), /No pending UPI/);
  assert.equal(new KhataStore(storage).balance('c1'), 250);
});
