const test = require('node:test');
const assert = require('node:assert/strict');
const { Link, uuid } = require('../bluetooth-link.js');

class Events {
  constructor() { this.events = new Map(); }
  addEventListener(n, f) { if (!this.events.has(n)) this.events.set(n, new Set()); this.events.get(n).add(f); }
  removeEventListener(n, f) { this.events.get(n)?.delete(f); }
  emit(n, e) { for (const f of this.events.get(n) || []) f(e); }
}
function fixture(options = {}) {
  const device = new Events();
  device.id = 'board-1';
  const notify = new Events();
  notify.startNotifications = async () => notify;
  const tx = {};
  const service = { getCharacteristic: async id => {
    if (id === uuid(3)) return notify;
    if (id === uuid(2)) return tx;
    throw Error('bad characteristic');
  }};
  device.gatt = {
    connected: false, connects: 0, fail: false,
    async connect() {
      this.connects++;
      if (this.fail) throw Error('radio unavailable');
      this.connected = true;
      return { getPrimaryService: async id => { assert.equal(id, uuid(1)); return service; } };
    },
    disconnect() {
      const wasConnected = this.connected;
      this.connected = false;
      if (wasConnected) device.emit('gattserverdisconnected');
    }
  };
  const values = new Map(), timers = new Map(), logs = [], messages = [];
  let seq = 0, visible = true;
  const storage = { getItem: k => values.get(k), setItem: (k,v) => values.set(k,v) };
  const bluetooth = { getDevices: async () => [device], requestDevice: async () => device };
  const link = new Link({ bluetooth, storage, log: m => logs.push(m), received: m => messages.push(m),
    later: (fn, ms) => { timers.set(++seq, {fn, ms}); return seq; },
    cancel: id => timers.delete(id), visible: () => visible, ...options });
  const tick = async () => {
    const [id, t] = timers.entries().next().value;
    timers.delete(id); t.fn();
    await new Promise(resolve => setImmediate(resolve));
    return t.ms;
  };
  return { link, device, notify, tx, values, timers, logs, messages, bluetooth, tick,
    visibility: v => { visible = v; link.visibilityChanged(); } };
}

test('picker connects, saves ID, receives notifications and reconnects with fresh subscription', async () => {
  const f = fixture();
  await f.link.choose();
  assert.equal(f.link.state, 'connected');
  assert.equal(f.link.tx, f.tx);
  assert.equal(f.values.get('jeepDeviceId'), f.device.id);
  f.notify.emit('characteristicvaluechanged', {target:{value:new TextEncoder().encode('Lights on')}});
  assert.deepEqual(f.messages, ['Lights on']);
  f.device.gatt.disconnect();
  assert.equal(f.link.state, 'waiting');
  assert.equal(f.link.tx, null);
  assert.equal(f.notify.events.get('characteristicvaluechanged').size, 0);
  assert.equal(await f.tick(), 1000);
  assert.equal(f.link.state, 'connected');
  assert.equal(f.device.events.get('gattserverdisconnected').size, 1);
  assert.equal(f.notify.events.get('characteristicvaluechanged').size, 1);
});

test('retry backoff is bounded and manual reconnect resets it', async () => {
  const f = fixture();
  await f.link.choose();
  f.device.gatt.fail = true;
  f.device.gatt.disconnect();
  const delays = [];
  while (f.timers.size) delays.push(await f.tick());
  assert.deepEqual(delays, [1000,2000,4000,8000,16000]);
  assert.equal(f.link.state, 'idle');
  assert.ok(f.logs.some(x => x.includes('exhausted')));
  f.device.gatt.fail = false;
  await f.link.reconnect();
  assert.equal(f.link.state, 'connected');
});

test('intentional disconnect and hidden page suppress retries', async () => {
  const f = fixture();
  await f.link.choose();
  f.device.gatt.disconnect();
  f.visibility(false);
  assert.equal(f.timers.size, 0);
  f.visibility(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.link.state, 'connected');
  f.link.stop();
  f.visibility(false); f.visibility(true);
  assert.equal(f.link.state, 'idle');
  assert.equal(f.timers.size, 0);
});

test('restore only the explicitly saved ID; unsupported lookup is recoverable', async () => {
  const f = fixture();
  await f.link.restore();
  assert.equal(f.device.gatt.connects, 0);
  f.values.set('jeepDeviceId', 'other');
  await f.link.restore();
  assert.equal(f.device.gatt.connects, 0);
  delete f.bluetooth.getDevices;
  await f.link.restore();
  assert.ok(f.logs.some(x => x.includes('unavailable')));
  await f.link.choose();
  assert.equal(f.link.state, 'connected');
  f.link.stop();
  const restored = fixture();
  restored.values.set('jeepDeviceId', restored.device.id);
  await restored.link.restore();
  assert.equal(restored.link.state, 'connected');
});

test('subscription failure clears handles and reports failing stage', async () => {
  const f = fixture();
  f.notify.startNotifications = async () => { throw Error('subscription denied'); };
  await f.link.choose();
  assert.equal(f.link.tx, null);
  assert.equal(f.device.gatt.connected, false);
  assert.equal(f.notify.events.get('characteristicvaluechanged').size, 0);
  assert.ok(f.logs.some(x => x.includes('notification subscription failed')));
  f.link.stop();
});

test('cancelled picker cannot reconnect after stop', async () => {
  let resolve;
  const f = fixture({ bluetooth: { requestDevice: () => new Promise(r => { resolve = r; }) } });
  const picking = f.link.choose();
  f.link.stop();
  resolve(f.device);
  await picking;
  assert.equal(f.link.state, 'idle');
  assert.equal(f.device.gatt.connects, 0);
});
