import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const htmlPath = new URL("../index.html", import.meta.url);
const html = readFileSync(htmlPath, "utf8");
const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, "dashboard script is present");

class Element {
  constructor(id = "") {
    this.id = id;
    this.value = "";
    this.disabled = false;
    this.textContent = "";
    this.children = [];
    this.handlers = {};
    this.attributes = {};
    this.dataset = {};
    this.checked = false;
  }

  addEventListener(name, handler) {
    this.handlers[name] = handler;
  }

  focus() {
    this.focused = true;
  }

  contains(target) {
    if (this === target) return true;
    return this.children.some(child => child.contains?.(target));
  }

  append(...children) {
    for (const child of children) child.parentElement = this;
    this.children.push(...children);
  }

  replaceChildren(...children) {
    for (const child of this.children) child.parentElement = null;
    for (const child of children) child.parentElement = this;
    this.children = children;
    this.textContent = "";
  }

  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(
        child => child !== this
      );
      this.parentElement = null;
    }
  }

  setAttribute(name, value) {
    this.attributes[name] = value;
  }

  setCustomValidity(message) {
    this.validationMessage = message;
  }

  reportValidity() {
    return Boolean(this.validationMessage);
  }
}

class FakeWebSocket {
  static OPEN = 1;
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    FakeWebSocket.instances.push(this);
  }

  send(message) {
    this.sent.push(JSON.parse(message));
  }

  receive(message) {
    this.onmessage({ data: JSON.stringify(message) });
  }

  open() {
    this.readyState = FakeWebSocket.OPEN;
  }

  close() {
    this.readyState = 3;
    this.onclose?.();
  }
}

function createPage() {
  const ids = [
    "connection-form", "url", "token", "insecure-ack", "status", "devices", "count",
    "refresh", "search", "domain", "attention-filter", "reset-filters", "disconnect", "connect"
  ];
  const elements = Object.fromEntries(ids.map(id => [id, new Element(id)]));
  elements.domain.value = "all";
  elements["attention-filter"].checked = false;
  let timerId = 0;
  const timers = new Map();
  const window = {
    location: { protocol: "http:" },
    setTimeout(callback, delay) {
      const id = ++timerId;
      timers.set(id, { callback, delay });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    }
  };
  const document = {
    getElementById(id) {
      return elements[id];
    },
    createElement() {
      return new Element();
    }
  };
  vm.runInNewContext(script, { document, window, WebSocket: FakeWebSocket, URL });
  FakeWebSocket.instances = [];
  return { elements, timers, document };
}

function connect(elements, url, token, { allowInsecure = false } = {}) {
  elements.url.value = url;
  elements.url.handlers.input?.();
  elements.token.value = token;
  elements["insecure-ack"].checked = allowInsecure;
  elements["connection-form"].handlers.submit({ preventDefault() {} });
  return FakeWebSocket.instances.at(-1);
}

async function authenticate(socket, states) {
  socket.open();
  socket.receive({ type: "auth_required" });
  socket.receive({ type: "auth_ok" });
  const subscription = socket.sent.find(message => message.type === "subscribe_events");
  assert.ok(subscription, "authentication subscribes to state changes");
  assert.equal(subscription.event_type, "state_changed");
  socket.receive({
    id: subscription.id,
    type: "result",
    success: true,
    result: null
  });
  await new Promise(resolve => setImmediate(resolve));
  const snapshot = socket.sent.find(message => message.type === "get_states");
  assert.ok(snapshot, "the initial snapshot follows the subscription");
  socket.receive({ id: snapshot.id, type: "result", success: true, result: states });
  await new Promise(resolve => setImmediate(resolve));
  return subscription.id;
}

async function completeService(socket, request, states) {
  socket.receive({ id: request.id, type: "result", success: true, result: [] });
  await new Promise(resolve => setImmediate(resolve));
  const snapshot = socket.sent.at(-1);
  assert.equal(snapshot.type, "get_states");
  socket.receive({ id: snapshot.id, type: "result", success: true, result: states });
  await new Promise(resolve => setImmediate(resolve));
}

test("connects, lists actual supported states, and refreshes after service calls", async () => {
  const { elements } = createPage();
  const devices = [
    { entity_id: "light.kitchen", state: "on", attributes: { friendly_name: "Kitchen" } },
    { entity_id: "switch.fan", state: "off", attributes: { friendly_name: "Fan" } },
    { entity_id: "sensor.temperature", state: "22", attributes: {} }
  ];
  const socket = connect(elements, "http://10.0.0.4:8123", "private-token", { allowInsecure: true });
  assert.equal(socket.url, "ws://10.0.0.4:8123/api/websocket");
  assert.equal(elements.token.value, "");
  await authenticate(socket, devices);

  assert.equal(elements.devices.children.length, 3);
  assert.match(elements.count.textContent, /3 matching · 3 supported · 0 need attention/);
  assert.equal(elements.devices.children[0].children[0].textContent, "Fan");

  const lightCard = elements.devices.children.find(card => card.children[1].textContent === "light.kitchen");
  const action = lightCard.children[3].handlers.click();
  const serviceCall = socket.sent.at(-1);
  assert.deepEqual(
    { domain: serviceCall.domain, service: serviceCall.service, entity_id: serviceCall.service_data.entity_id },
    { domain: "light", service: "turn_off", entity_id: "light.kitchen" }
  );
  socket.receive({ id: serviceCall.id, type: "result", success: true, result: [] });
  await new Promise(resolve => setImmediate(resolve));
  const refresh = socket.sent.at(-1);
  assert.equal(refresh.type, "get_states");
  socket.receive({
    id: refresh.id,
    type: "result",
    success: true,
    result: [{ ...devices[0], state: "off" }, devices[1], devices[2]]
  });
  await action;
  const updatedLight = elements.devices.children.find(card => card.children[1].textContent === "light.kitchen");
  assert.equal(updatedLight.children[3].textContent, "Turn on");
  const switchCard = elements.devices.children.find(card => card.children[1].textContent === "switch.fan");
  assert.equal(switchCard.children.at(-1).textContent, "Read only");
});

test("subscribes before snapshot and applies buffered, ordered and removal events", async () => {
  const { elements } = createPage();
  const socket = connect(elements, "https://ha.example.test", "state-token");
  socket.open();
  socket.receive({ type: "auth_required" });
  socket.receive({ type: "auth_ok" });
  const subscription = socket.sent.find(message => message.type === "subscribe_events");
  assert.ok(subscription);
  socket.receive({
    id: subscription.id,
    type: "result",
    success: true,
    result: null
  });
  await new Promise(resolve => setImmediate(resolve));
  const snapshot = socket.sent.find(message => message.type === "get_states");
  assert.ok(snapshot);

  socket.receive({
    id: subscription.id,
    type: "event",
    event: {
      event_type: "state_changed",
      data: {
        entity_id: "sensor.room_temperature",
        old_state: null,
        new_state: {
          entity_id: "sensor.room_temperature",
          state: "21.5",
          last_updated: "2026-12-26T04:00:02+00:00",
          attributes: { friendly_name: "Room temperature" }
        }
      }
    }
  });
  socket.receive({
    id: subscription.id,
    type: "event",
    event: {
      event_type: "state_changed",
      data: {
        entity_id: "lock.front_door",
        old_state: null,
        new_state: {
          entity_id: "lock.front_door",
          state: "locked",
          attributes: {}
        }
      }
    }
  });
  socket.receive({
    id: snapshot.id,
    type: "result",
    success: true,
    result: [
      {
        entity_id: "sensor.room_temperature",
        state: "20.0",
        last_updated: "2026-12-26T04:00:01+00:00",
        attributes: { friendly_name: "Room temperature" }
      },
      {
        entity_id: "light.reading_lamp",
        state: "on",
        attributes: {
          friendly_name: "Reading lamp",
          brightness: 180,
          supported_color_modes: ["brightness"]
        }
      }
    ]
  });
  await new Promise(resolve => setImmediate(resolve));
  const lampCard = elements.devices.children.find(item =>
    item.children[1]?.textContent === "light.reading_lamp"
  );
  const brightness = lampCard.children.find(child =>
    child.children?.some(input => input.id?.startsWith("brightness-"))
  ).children[1];
  brightness.focus();
  let card = elements.devices.children.find(item =>
    item.children[1]?.textContent === "sensor.room_temperature"
  );
  assert.equal(card.children[2].textContent, "State: 21.5");
  assert.equal(card.children.at(-1).textContent, "Read only");

  socket.receive({
    id: subscription.id + 1,
    type: "event",
    event: {
      event_type: "state_changed",
      data: {
        entity_id: "sensor.room_temperature",
        old_state: null,
        new_state: {
          entity_id: "sensor.room_temperature",
          state: "18.0",
          last_updated: "2026-12-26T03:59:59+00:00",
          attributes: { friendly_name: "Room temperature" }
        }
      }
    }
  });
  socket.receive({
    id: subscription.id,
    type: "event",
    event: {
      event_type: "state_changed",
      data: {
        entity_id: "sensor.room_temperature",
        old_state: { entity_id: "sensor.room_temperature", state: "21.5" },
        new_state: {
          entity_id: "sensor.other",
          state: "99",
          last_updated: "2026-12-26T04:00:04+00:00",
          attributes: {}
        }
      }
    }
  });
  socket.receive({
    id: subscription.id,
    type: "event",
    event: {
      event_type: "state_changed",
      data: {
        entity_id: "sensor.room_temperature",
        old_state: { entity_id: "sensor.room_temperature", state: "21.5" }
      }
    }
  });
  card = elements.devices.children.find(item =>
    item.children[1]?.textContent === "sensor.room_temperature"
  );
  assert.equal(card.children[2].textContent, "State: 21.5");

  socket.receive({
    id: subscription.id,
    type: "event",
    event: {
      event_type: "state_changed",
      data: {
        entity_id: "sensor.room_temperature",
        old_state: null,
        new_state: {
          entity_id: "sensor.room_temperature",
          state: "22.0",
          last_updated: "2026-12-26T04:00:03+00:00",
          attributes: { friendly_name: "Room temperature" }
        }
      }
    }
  });
  assert.equal(
    elements.devices.children.find(item =>
      item.children[1]?.textContent === "light.reading_lamp"
    ),
    lampCard,
    "unrelated state events do not replace another entity's focused controls"
  );
  assert.equal(
    lampCard.children.find(child =>
      child.children?.some(input => input.id?.startsWith("brightness-"))
    ).children[1],
    brightness,
    "an unrelated sensor event preserves the active slider element"
  );
  card = elements.devices.children.find(item =>
    item.children[1]?.textContent === "sensor.room_temperature"
  );
  assert.equal(card.children[2].textContent, "State: 22.0");

  socket.receive({
    id: subscription.id,
    type: "event",
    event: {
      event_type: "state_changed",
      data: {
        entity_id: "sensor.room_temperature",
        old_state: { entity_id: "sensor.room_temperature", state: "22.0" },
        new_state: null
      }
    }
  });
  assert.equal(elements.devices.children.length, 1);
  assert.equal(elements.devices.children[0].children[1].textContent, "light.reading_lamp");
  assert.match(elements.count.textContent, /1 matching · 1 supported/);
});

test("falls back to manual refresh when state subscription is unavailable", async () => {
  const { elements } = createPage();
  const socket = connect(elements, "https://ha.example.test", "fallback-token");
  socket.open();
  socket.receive({ type: "auth_required" });
  socket.receive({ type: "auth_ok" });
  const subscription = socket.sent.find(message => message.type === "subscribe_events");
  socket.receive({
    id: subscription.id,
    type: "result",
    success: false,
    error: { message: "untrusted service details" }
  });
  await new Promise(resolve => setImmediate(resolve));
  const snapshot = socket.sent.find(message => message.type === "get_states");
  assert.ok(snapshot, "snapshot fallback is requested after subscription failure");
  socket.receive({
    id: snapshot.id,
    type: "result",
    success: true,
    result: [{ entity_id: "sensor.temperature", state: "20", attributes: {} }]
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(elements.status.textContent, /manual refresh/);
  assert.doesNotMatch(elements.status.textContent, /untrusted/);
  assert.equal(elements.refresh.disabled, false);
});

test("Needs attention filters unknown/unavailable entities and resets with accurate counts", async () => {
  const { elements } = createPage();
  const socket = connect(elements, "https://ha.example.test", "attention-token");
  const subscriptionId = await authenticate(socket, [
    { entity_id: "sensor.good", state: "21", attributes: { friendly_name: "Good sensor" } },
    { entity_id: "sensor.missing", state: "unknown", attributes: { friendly_name: "Unknown sensor" } },
    { entity_id: "binary_sensor.gone", state: "unavailable", attributes: { friendly_name: "Unavailable sensor" } },
    { entity_id: "light.no_response", state: "unavailable", attributes: { friendly_name: "Unavailable light" } }
  ]);
  const byId = id => elements.devices.children.find(card =>
    card.children[1]?.textContent === id
  );

  assert.match(elements.count.textContent, /4 matching · 4 supported · 3 need attention/);
  assert.match(byId("binary_sensor.gone").children[2].textContent, /Unavailable in Home Assistant/);
  assert.doesNotMatch(byId("binary_sensor.gone").children[2].textContent, /physically offline/i);
  assert.equal(byId("light.no_response").children[3].disabled, true);

  socket.receive({
    id: subscriptionId,
    type: "event",
    event: {
      event_type: "state_changed",
      data: {
        entity_id: "sensor.good",
        old_state: { entity_id: "sensor.good", state: "21" },
        new_state: {
          entity_id: "sensor.good",
          state: "unavailable",
          last_updated: "2026-12-26T04:06:00+00:00",
          attributes: { friendly_name: "Good sensor" }
        }
      }
    }
  });
  assert.match(elements.count.textContent, /4 matching · 4 supported · 4 need attention/);
  assert.match(byId("sensor.good").children[2].textContent, /Unavailable in Home Assistant/);

  elements["attention-filter"].checked = true;
  elements["attention-filter"].handlers.change();
  assert.equal(elements.devices.children.length, 4);
  assert.match(elements.count.textContent, /4 matching · 4 supported · 4 need attention/);

  elements.domain.value = "sensor";
  elements.domain.handlers.change();
  assert.equal(elements.devices.children.length, 2);
  assert.equal(elements.devices.children[0].children[1].textContent, "sensor.good");
  elements.search.value = "no matches";
  elements.search.handlers.input();
  assert.match(elements.devices.children[0].textContent, /No supported entities match/);

  elements["reset-filters"].handlers.click();
  assert.equal(elements.search.value, "");
  assert.equal(elements.domain.value, "all");
  assert.equal(elements["attention-filter"].checked, false);
  assert.equal(elements.devices.children.length, 4);
  assert.equal(elements.search.focused, true);
});

test("unrelated sensor additions preserve slider focus and apply when focus leaves", async () => {
  const { elements, document } = createPage();
  const socket = connect(elements, "https://ha.example.test", "focus-token");
  const subscriptionId = await authenticate(socket, [
    {
      entity_id: "light.desk",
      state: "on",
      attributes: {
        friendly_name: "Desk light",
        brightness: 140,
        supported_color_modes: ["brightness"]
      }
    }
  ]);
  const lightCard = elements.devices.children[0];
  const slider = lightCard.children.find(child =>
    child.children?.some(input => input.id?.startsWith("brightness-"))
  ).children[1];
  document.activeElement = slider;

  socket.receive({
    id: subscriptionId,
    type: "event",
    event: {
      event_type: "state_changed",
      data: {
        entity_id: "sensor.new_temperature",
        old_state: null,
        new_state: {
          entity_id: "sensor.new_temperature",
          state: "19",
          last_updated: "2026-12-26T04:05:00+00:00",
          attributes: { friendly_name: "New temperature" }
        }
      }
    }
  });
  assert.equal(elements.devices.children[0], lightCard);
  assert.equal(elements.devices.children[0].children[4].children[1], slider);
  assert.match(elements.count.textContent, /2 matching · 2 supported/);

  slider.handlers.blur();
  assert.equal(elements.devices.children.length, 2);
  assert.equal(
    elements.devices.children.some(card =>
      card.children[1]?.textContent === "sensor.new_temperature"
    ),
    true
  );
});

test("a failed initial state load is distinct from an empty instance and can be retried", async () => {
  const { elements } = createPage();
  const socket = connect(elements, "https://ha.example.test", "failure-token");
  socket.open();
  socket.receive({ type: "auth_required" });
  socket.receive({ type: "auth_ok" });
  const subscription = socket.sent.find(message => message.type === "subscribe_events");
  await new Promise(resolve => setImmediate(resolve));
  socket.receive({
    id: subscription.id, type: "result", success: true, result: null
  });
  await new Promise(resolve => setImmediate(resolve));
  const failedSnapshot = socket.sent.find(message => message.type === "get_states");
  socket.receive({
    id: failedSnapshot.id, type: "result", success: false,
    error: { message: "untrusted token echo" }
  });
  await new Promise(resolve => setImmediate(resolve));

  assert.match(elements.devices.children[0].textContent, /Could not load entity states/);
  assert.doesNotMatch(elements.devices.children[0].textContent, /No supported entities found/);
  assert.doesNotMatch(elements.status.textContent, /untrusted token echo/);

  elements.refresh.handlers.click();
  const retry = socket.sent.at(-1);
  assert.equal(retry.type, "get_states");
  socket.receive({ id: retry.id, type: "result", success: true, result: [] });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(elements.devices.children[0].textContent, /No supported entities found/);
  assert.match(elements.status.textContent, /live updates/);
});

test("renders sensors read-only and exposes only reported light/fan capabilities", async () => {
  const { elements } = createPage();
  const socket = connect(elements, "https://ha.example.test", "feature-token");
  const states = [
    {
      entity_id: "light.dimmable",
      state: "on",
      attributes: {
        friendly_name: "Dimmable light",
        brightness: 128,
        supported_color_modes: ["brightness", "color_temp"],
        min_color_temp_kelvin: 2000,
        max_color_temp_kelvin: 6500,
        color_temp_kelvin: 3000
      }
    },
    { entity_id: "fan.office", state: "off", attributes: { friendly_name: "Office fan" } },
    { entity_id: "sensor.temperature", state: "19", attributes: { friendly_name: "Temperature" } },
    { entity_id: "binary_sensor.door", state: "off", attributes: { friendly_name: "Door" } },
    {
      entity_id: "climate.lounge",
      state: "heat",
      attributes: {
        friendly_name: "Lounge",
        supported_features: 1,
        min_temp: 16,
        max_temp: 30,
        target_temp_step: 0.5,
        temperature: 21,
        temperature_unit: "°C"
      }
    }
  ];
  await authenticate(socket, states);

  const card = id => elements.devices.children.find(item => item.children[1]?.textContent === id);
  assert.equal(card("sensor.temperature").children.at(-1).textContent, "Read only");
  assert.equal(card("binary_sensor.door").children.at(-1).textContent, "Read only");
  assert.equal(card("fan.office").children[3].textContent, "Turn on");
  const range = card("light.dimmable").children.find(child =>
    child.children?.some(input => input.id?.startsWith("brightness-"))
  ).children[1];
  assert.equal(range.type, "range");
  range.value = "65";
  range.handlers.change();
  const lightRequest = socket.sent.at(-1);
  assert.equal(lightRequest.domain, "light");
  assert.equal(lightRequest.service, "turn_on");
  assert.equal(lightRequest.service_data.brightness_pct, 65);
  await completeService(socket, lightRequest, states);
  const colorRange = card("light.dimmable").children.find(child =>
    child.children?.some(input => input.id?.startsWith("color-temperature-"))
  ).children[1];
  assert.equal(colorRange.type, "range");
  colorRange.value = "4500";
  colorRange.handlers.change();
  const colorRequest = socket.sent.at(-1);
  assert.equal(colorRequest.service_data.color_temp_kelvin, 4500);
  await completeService(socket, colorRequest, states);

  let climateCard = card("climate.lounge");
  const temperatureInput = climateCard.children.at(-1).children[1];
  const setTemperature = climateCard.children.at(-1).children[2];
  temperatureInput.value = "31";
  setTemperature.handlers.click();
  assert.equal(
    temperatureInput.validationMessage,
    "Enter a value from 16 to 30 in steps of 0.5."
  );
  temperatureInput.value = "24.1";
  setTemperature.handlers.click();
  assert.equal(socket.sent.filter(message => message.type === "call_service").length, 2);
  const serviceCount = socket.sent.filter(message => message.type === "call_service").length;
  temperatureInput.value = "24";
  setTemperature.handlers.click();
  const climateRequest = socket.sent.at(-1);
  assert.equal(climateRequest.type, "call_service");
  assert.equal(climateRequest.domain, "climate");
  assert.equal(climateRequest.service, "set_temperature");
  assert.equal(climateRequest.service_data.temperature, 24);
  assert.equal(serviceCount + 1, socket.sent.filter(message => message.type === "call_service").length);
  await completeService(socket, climateRequest, states);
});

test("non-string friendly names safely fall back for display, sorting, search and labels", async () => {
  const { elements } = createPage();
  const socket = connect(elements, "https://ha.example.test", "friendly-name-token");
  await authenticate(socket, [
    {
      entity_id: "light.zed",
      state: "on",
      attributes: { friendly_name: { text: "untrusted object" } }
    },
    {
      entity_id: "sensor.named",
      state: "20",
      attributes: { friendly_name: "Alpha" }
    }
  ]);

  assert.deepEqual(
    elements.devices.children.map(card => card.children[1].textContent),
    ["sensor.named", "light.zed"]
  );
  const lightCard = elements.devices.children[1];
  assert.equal(lightCard.children[0].textContent, "light.zed");
  assert.equal(lightCard.children[3].attributes["aria-label"], "Turn off light.zed");

  elements.search.value = "light.zed";
  elements.search.handlers.input({ type: "input" });
  assert.equal(elements.devices.children.length, 1);
  assert.equal(elements.devices.children[0].children[0].textContent, "light.zed");
  elements.search.value = "untrusted object";
  elements.search.handlers.input({ type: "input" });
  assert.match(elements.devices.children[0].textContent, /No supported entities match/);
});

test("ignores stale socket events and clears devices across reconnects", async () => {
  const { elements } = createPage();
  const oldSocket = connect(elements, "http://10.0.0.4:8123", "old-token", { allowInsecure: true });
  const oldSubscription = await authenticate(oldSocket, [
    { entity_id: "light.old_home", state: "on", attributes: { friendly_name: "Old home" } }
  ]);
  assert.equal(elements.devices.children.length, 1);

  const newSocket = connect(elements, "https://ha.example.test", "new-token");
  assert.equal(oldSocket.readyState, 3);
  assert.equal(newSocket.url, "wss://ha.example.test/api/websocket");
  assert.equal(elements.devices.children.length, 1);
  assert.match(elements.devices.children[0].textContent, /Connecting/);

  oldSocket.receive({ type: "auth_required" });
  oldSocket.receive({
    id: oldSubscription,
    type: "event",
    event: {
      event_type: "state_changed",
      data: {
        entity_id: "light.injected",
        old_state: null,
        new_state: { entity_id: "light.injected", state: "on", attributes: {} }
      }
    }
  });
  oldSocket.onerror();
  assert.equal(oldSocket.sent.some(message => message.access_token === "new-token"), false);
  assert.equal(newSocket.sent.length, 0);

  newSocket.open();
  newSocket.receive({ type: "auth_required" });
  assert.deepEqual(newSocket.sent[0], { type: "auth", access_token: "new-token" });
  newSocket.receive({ type: "auth_ok" });
  const subscription = newSocket.sent.find(message => message.type === "subscribe_events");
  newSocket.receive({
    id: subscription.id, type: "result", success: true, result: null
  });
  await new Promise(resolve => setImmediate(resolve));
  const request = newSocket.sent.find(message => message.type === "get_states");
  newSocket.receive({ id: request.id, type: "result", success: true, result: [] });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(elements.devices.children[0].textContent, /No supported entities/);
});

test("does not send a new connection's token to an old endpoint", () => {
  const { elements } = createPage();
  const oldSocket = connect(elements, "http://old-ha.local:8123", "old-token", { allowInsecure: true });
  const newSocket = connect(elements, "http://new-ha.local:8123", "new-token", { allowInsecure: true });
  const statusBeforeStaleEvents = elements.status.textContent;

  oldSocket.receive({ type: "auth_required" });
  oldSocket.onerror();
  assert.equal(oldSocket.sent.length, 0);
  assert.equal(elements.status.textContent, statusBeforeStaleEvents);

  newSocket.open();
  newSocket.receive({ type: "auth_required" });
  assert.deepEqual(newSocket.sent[0], { type: "auth", access_token: "new-token" });
});

test("disconnect clears live device controls and connection state", async () => {
  const { elements } = createPage();
  const socket = connect(elements, "http://ha.local:8123", "token", { allowInsecure: true });
  await authenticate(socket, [
    { entity_id: "light.kitchen", state: "on", attributes: { friendly_name: "Kitchen" } }
  ]);
  assert.equal(elements.devices.children[0].children[3].disabled, false);

  elements.disconnect.handlers.click();
  assert.equal(socket.readyState, 3);
  assert.equal(elements.devices.children.length, 1);
  assert.match(elements.devices.children[0].textContent, /Connect to Home Assistant/);
  assert.equal(elements.refresh.disabled, true);
  assert.equal(elements.disconnect.disabled, true);
});

test("HTTP needs consent before opening a socket or sending the token", () => {
  const { elements } = createPage();
  elements.url.value = "192.168.1.50";
  elements.token.value = "must-not-be-sent";
  elements["connection-form"].handlers.submit({ preventDefault() {} });

  assert.equal(FakeWebSocket.instances.length, 0);
  assert.equal(elements.token.value, "must-not-be-sent");
  assert.match(elements.status.textContent, /HTTP sends the access token unencrypted/);

  elements["insecure-ack"].checked = true;
  elements.url.value = "192.168.1.51";
  elements.url.handlers.input();
  assert.equal(elements["insecure-ack"].checked, false);
  elements["connection-form"].handlers.submit({ preventDefault() {} });
  assert.equal(FakeWebSocket.instances.length, 0);
});

test("accepts bare IPv4 and preserves explicit URL ports and paths", () => {
  const { elements } = createPage();
  const bareIp = connect(elements, "192.168.1.50", "local-token", { allowInsecure: true });
  assert.equal(bareIp.url, "ws://192.168.1.50:8123/api/websocket");
  assert.match(elements.status.textContent, /HTTP sends the access token unencrypted/);

  const explicitUrl = connect(
    elements,
    "https://ha.example.test:9443/homeassistant/",
    "remote-token"
  );
  assert.equal(
    explicitUrl.url,
    "wss://ha.example.test:9443/homeassistant/api/websocket"
  );
});

test("shows understandable connection errors and times out unanswered requests", async () => {
  const { elements, timers } = createPage();
  const socket = connect(elements, "http://192.168.1.10:8123", "token", { allowInsecure: true });
  socket.onerror();
  assert.match(elements.status.textContent, /URL, network, TLS/);

  socket.open();
  socket.receive({ type: "auth_required" });
  socket.receive({ type: "auth_ok" });
  const subscription = socket.sent.find(message => message.type === "subscribe_events");
  socket.receive({
    id: subscription.id, type: "result", success: true, result: null
  });
  await new Promise(resolve => setImmediate(resolve));
  const request = socket.sent.find(message => message.type === "get_states");
  const timeout = [...timers.entries()].find(([, timer]) => timer.delay === 15000);
  assert.ok(timeout, "the state request has a timeout");
  timers.delete(timeout[0]);
  timeout[1].callback();
  await Promise.resolve();
  assert.match(elements.status.textContent, /request timed out/);
  assert.equal(request.type, "get_states");
});

test("a failed state refresh after a service call re-enables the control", async () => {
  const { elements, timers } = createPage();
  const socket = connect(elements, "http://ha.local:8123", "token", { allowInsecure: true });
  await authenticate(socket, [
    { entity_id: "light.kitchen", state: "on", attributes: { friendly_name: "Kitchen" } }
  ]);
  const button = elements.devices.children[0].children[3];
  const action = button.handlers.click();
  const serviceCall = socket.sent.at(-1);
  socket.receive({ id: serviceCall.id, type: "result", success: true, result: [] });
  await new Promise(resolve => setImmediate(resolve));
  const request = socket.sent.at(-1);
  const timeout = [...timers.entries()].find(([, timer]) => timer.delay === 15000);
  assert.ok(timeout);
  timers.delete(timeout[0]);
  timeout[1].callback();
  await action;
  assert.equal(elements.devices.children[0].children[3].disabled, false);
  assert.match(elements.status.textContent, /request timed out/);
  assert.equal(request.type, "get_states");
});

test("filter re-renders keep a device disabled while its service call is pending", async () => {
  const { elements } = createPage();
  const socket = connect(elements, "https://ha.example.test", "test-only-token");
  const states = [
    { entity_id: "light.kitchen", state: "on", attributes: { friendly_name: "Kitchen" } }
  ];
  await authenticate(socket, states);

  const action = elements.devices.children[0].children[3].handlers.click();
  assert.equal(elements.devices.children[0].children[3].disabled, true);
  elements.search.value = "Kitchen";
  elements.search.handlers.input({ type: "input" });
  assert.equal(elements.devices.children[0].children[3].disabled, true);
  elements.domain.value = "light";
  elements.domain.handlers.change({ type: "change" });
  assert.equal(elements.devices.children[0].children[3].disabled, true);

  const serviceCall = socket.sent.at(-1);
  socket.receive({ id: serviceCall.id, type: "result", success: true, result: [] });
  await new Promise(resolve => setImmediate(resolve));
  const refresh = socket.sent.at(-1);
  socket.receive({
    id: refresh.id,
    type: "result",
    success: true,
    result: [{ ...states[0], state: "off" }]
  });
  await action;
  assert.equal(elements.devices.children[0].children[3].disabled, false);
});

test("a previous connection cannot clear a same-entity pending action after reconnect", async () => {
  const { elements } = createPage();
  const oldSocket = connect(elements, "https://old-ha.example.test", "old-test-token");
  const states = [
    { entity_id: "light.kitchen", state: "on", attributes: { friendly_name: "Kitchen" } }
  ];
  await authenticate(oldSocket, states);
  const oldAction = elements.devices.children[0].children[3].handlers.click();
  const oldService = oldSocket.sent.at(-1);

  const newSocket = connect(elements, "https://new-ha.example.test", "new-test-token");
  await authenticate(newSocket, states);
  const newAction = elements.devices.children[0].children[3].handlers.click();
  const newService = newSocket.sent.at(-1);

  oldSocket.receive({ id: oldService.id, type: "result", success: true, result: [] });
  assert.equal(elements.devices.children[0].children[3].disabled, true);
  await oldAction;

  newSocket.receive({ id: newService.id, type: "result", success: true, result: [] });
  await new Promise(resolve => setImmediate(resolve));
  const refresh = newSocket.sent.at(-1);
  newSocket.receive({
    id: refresh.id,
    type: "result",
    success: true,
    result: [{ ...states[0], state: "off" }]
  });
  await newAction;
  assert.equal(elements.devices.children[0].children[3].disabled, false);
});

test("refresh click loads states and hides untrusted WebSocket error text", async () => {
  const { elements } = createPage();
  const socket = connect(elements, "https://ha.example.test", "test-token");
  await authenticate(socket, [
    { entity_id: "light.kitchen", state: "on", attributes: { friendly_name: "Kitchen" } }
  ]);

  const refresh = elements.refresh.handlers.click({ type: "click", target: elements.refresh });
  const request = socket.sent.at(-1);
  assert.equal(request.type, "get_states");
  socket.receive({
    id: request.id,
    type: "result",
    success: false,
    error: { message: "token test-token should not be shown" }
  });
  await refresh;
  assert.doesNotMatch(elements.status.textContent, /test-token/);
  assert.match(elements.status.textContent, /Home Assistant rejected the request/);
});

test("manual fallback refresh drops stale snapshots and queues post-service refresh", async () => {
  const { elements } = createPage();
  const socket = connect(elements, "https://ha.example.test", "refresh-race-token");
  socket.open();
  socket.receive({ type: "auth_required" });
  socket.receive({ type: "auth_ok" });
  const subscription = socket.sent.find(message => message.type === "subscribe_events");
  socket.receive({
    id: subscription.id,
    type: "result",
    success: false,
    error: { message: "subscription unavailable" }
  });
  await new Promise(resolve => setImmediate(resolve));

  const initial = socket.sent.at(-1);
  assert.equal(initial.type, "get_states");
  socket.receive({
    id: initial.id,
    type: "result",
    success: true,
    result: [{ entity_id: "light.kitchen", state: "on", attributes: {} }]
  });
  await new Promise(resolve => setImmediate(resolve));

  const manualRefresh = elements.refresh.handlers.click({ type: "click" });
  const staleSnapshot = socket.sent.at(-1);
  assert.equal(staleSnapshot.type, "get_states");
  const lightButton = elements.devices.children[0].children[3];
  const serviceAction = lightButton.handlers.click();
  const serviceRequest = socket.sent.at(-1);
  assert.equal(serviceRequest.type, "call_service");
  socket.receive({
    id: serviceRequest.id,
    type: "result",
    success: true,
    result: []
  });
  await new Promise(resolve => setImmediate(resolve));

  socket.receive({
    id: staleSnapshot.id,
    type: "result",
    success: true,
    result: [{ entity_id: "light.kitchen", state: "off", attributes: {} }]
  });
  await new Promise(resolve => setImmediate(resolve));
  const postServiceSnapshot = socket.sent.at(-1);
  assert.equal(postServiceSnapshot.type, "get_states");
  assert.notEqual(postServiceSnapshot.id, staleSnapshot.id);
  assert.equal(elements.devices.children[0].children[2].textContent, "State: on");
  assert.equal(elements.devices.children[0].children[3].disabled, true);

  socket.receive({
    id: postServiceSnapshot.id,
    type: "result",
    success: true,
    result: [{ entity_id: "light.kitchen", state: "off", attributes: {} }]
  });
  await Promise.all([manualRefresh, serviceAction]);
  assert.equal(elements.devices.children[0].children[2].textContent, "State: off");
  assert.equal(elements.devices.children[0].children[3].disabled, false);
});

test("HTML document ends with its actual closing tags", () => {
  assert.match(html, /<\/body>\s*<\/html>\s*$/);
});
