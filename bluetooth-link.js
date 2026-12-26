/* Shared by the browser and Node's built-in test runner. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.XJBluetooth = factory();
})(globalThis, function () {
  const uuid = n => `6e40000${n}-b5a3-f393-e0a9-e50e24dcca9e`;
  class Link {
    constructor({ bluetooth, storage, log = () => {}, changed = () => {},
      received = () => {}, later = setTimeout, cancel = clearTimeout,
      visible = () => true }) {
      Object.assign(this, { bluetooth, storage, log, changed, received, later, cancel, visible });
      this.device = null;
      this.tx = null;
      this.state = 'idle';
      this.attempt = 0;
      this.timer = null;
      this.enabled = true;
      this.generation = 0;
      this.listeners = new WeakMap();
      this.notification = null;
    }
    stateTo(state) { this.state = state; this.changed(state); }
    readId() { try { return this.storage.getItem('jeepDeviceId'); } catch { return null; } }
    saveId(id) { try { this.storage.setItem('jeepDeviceId', id); } catch { this.log('Device ID could not be saved'); } }
    clearTimer() { if (this.timer !== null) this.cancel(this.timer); this.timer = null; }
    watch(device) {
      if (this.listeners.has(device)) return;
      const fn = () => {
        if (this.device !== device || this.state !== 'connected') return;
        this.clearHandles();
        this.log('GATT disconnected');
        this.stateTo('idle');
        this.retry();
      };
      device.addEventListener('gattserverdisconnected', fn);
      this.listeners.set(device, fn);
    }
    clearHandles() {
      if (this.notification) {
        const [characteristic, fn] = this.notification;
        characteristic.removeEventListener('characteristicvaluechanged', fn);
      }
      this.notification = null;
      this.tx = null;
    }
    retry() {
      this.clearTimer();
      if (!this.enabled || !this.visible() || !this.device) return;
      const delays = [1000, 2000, 4000, 8000, 16000];
      if (this.attempt >= delays.length) {
        this.log('Automatic retries exhausted; tap Reconnect');
        this.stateTo('idle');
        return;
      }
      const delay = delays[this.attempt++];
      this.log(`Retry ${this.attempt}/${delays.length} in ${delay} ms`);
      this.stateTo('waiting');
      this.timer = this.later(() => {
        this.timer = null;
        if (this.visible() && this.enabled) void this.open(this.device);
      }, delay);
    }
    async open(device) {
      if (!device || this.state === 'connecting' || this.state === 'connected' || !this.enabled) return;
      this.clearTimer();
      this.device = device;
      this.watch(device);
      const generation = ++this.generation;
      this.stateTo('connecting');
      let stage = 'GATT connect';
      const current = () => generation === this.generation && this.enabled;
      try {
        this.log(stage);
        const server = await device.gatt.connect();
        if (!current()) {
          if (!this.enabled || this.device !== device) device.gatt.disconnect();
          return;
        }
        stage = 'service discovery';
        this.log(stage);
        const service = await server.getPrimaryService(uuid(1));
        if (!current()) return;
        stage = 'characteristic discovery';
        this.log(stage);
        const notify = await service.getCharacteristic(uuid(3));
        const tx = await service.getCharacteristic(uuid(2));
        if (!current()) return;
        stage = 'notification subscription';
        this.log(stage);
        const fn = e => { if (current()) this.received(new TextDecoder().decode(e.target.value)); };
        notify.addEventListener('characteristicvaluechanged', fn);
        this.notification = [notify, fn];
        await notify.startNotifications();
        if (!current() || !device.gatt.connected) throw new Error('Disconnected during setup');
        this.tx = tx;
        this.saveId(device.id);
        this.attempt = 0;
        this.log('Connected; notifications active');
        this.stateTo('connected');
      } catch (e) {
        if (!current()) return;
        this.clearHandles();
        this.log(`${stage} failed: ${e.name}: ${e.message}`);
        try { device.gatt.disconnect(); } catch {}
        this.stateTo('idle');
        this.retry();
      }
    }
    async choose() {
      if (!this.bluetooth || this.state === 'connecting' || this.state === 'connected') return;
      this.clearTimer();
      this.enabled = true;
      this.attempt = 0;
      this.stateTo('connecting');
      const generation = ++this.generation;
      try {
        // Called directly from a click so the browser retains user activation.
        const device = await this.bluetooth.requestDevice({ filters: [{ services: [uuid(1)] }] });
        if (generation !== this.generation) return;
        this.stateTo('idle');
        await this.open(device);
      } catch (e) {
        if (generation !== this.generation) return;
        this.log(`Device picker: ${e.name}: ${e.message}`);
        this.stateTo('idle');
      }
    }
    async restore() {
      if (!this.bluetooth || !this.enabled || !this.visible() ||
          ['connecting', 'connected', 'waiting'].includes(this.state)) return;
      if (this.device) { await this.open(this.device); return; }
      if (typeof this.bluetooth.getDevices !== 'function') {
        this.log('getDevices unavailable; use Choose board');
        return;
      }
      const generation = ++this.generation;
      this.stateTo('connecting');
      try {
        const devices = await this.bluetooth.getDevices();
        if (generation !== this.generation) return;
        const id = this.readId();
        const device = id && devices.find(d => d.id === id);
        this.stateTo('idle');
        if (device) await this.open(device);
        else this.log('Saved board not available; use Choose board');
      } catch (e) {
        if (generation !== this.generation) return;
        this.log(`Restore failed: ${e.name}: ${e.message}`);
        this.stateTo('idle');
      }
    }
    stop() {
      this.enabled = false;
      ++this.generation;
      this.clearTimer();
      this.clearHandles();
      try { this.device?.gatt.disconnect(); } catch {}
      this.stateTo('idle');
      this.log('Disconnected by user');
    }
    reconnect() {
      this.enabled = true;
      this.attempt = 0;
      if (this.device) return this.open(this.device);
      return this.restore();
    }
    visibilityChanged() {
      if (!this.visible()) {
        this.clearTimer();
        if (this.state === 'waiting') this.stateTo('idle');
        this.log('Page hidden; automatic retries paused');
      } else if (this.enabled) {
        this.attempt = 0;
        void this.restore();
      }
    }
  }
  return { Link, uuid };
});
