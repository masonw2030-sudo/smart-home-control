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
  }

  addEventListener(name, handler) {
    this.handlers[name] = handler;
  }

  append(...children) {
    this.children.push(...children);
  }

  replaceChildren(...children) {
    this.children = children;
    this.textContent = "";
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
    "refresh", "search", "domain", "disconnect", "connect"
  ];
  const elements = Object.fromEntries(ids.map(id => [id, new Element(id)]));
  elements.domain.value = "all";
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
  return { elements, timers };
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
  const request = socket.sent.find(message => message.type === "get_states");
  assert.ok(request, "authentication success requests Home Assistant states");
  socket.receive({ id: request.id, type: "result", success: true, result: states });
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

  assert.equal(elements.devices.children.length, 2);
  assert.equal(elements.count.textContent, "2 devices");
  assert.equal(elements.devices.children[0].children[0].textContent, "Fan");

  const action = elements.devices.children[1].children[3].handlers.click();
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
  assert.equal(elements.devices.children[1].children[3].textContent, "Turn on");
});

test("ignores stale socket events and clears devices across reconnects", async () => {
  const { elements } = createPage();
  const oldSocket = connect(elements, "http://10.0.0.4:8123", "old-token", { allowInsecure: true });
  await authenticate(oldSocket, [
    { entity_id: "light.old_home", state: "on", attributes: { friendly_name: "Old home" } }
  ]);
  assert.equal(elements.devices.children.length, 1);

  const newSocket = connect(elements, "https://ha.example.test", "new-token");
  assert.equal(oldSocket.readyState, 3);
  assert.equal(newSocket.url, "wss://ha.example.test/api/websocket");
  assert.equal(elements.devices.children.length, 1);
  assert.match(elements.devices.children[0].textContent, /Connecting/);

  oldSocket.receive({ type: "auth_required" });
  oldSocket.onerror();
  assert.equal(oldSocket.sent.some(message => message.access_token === "new-token"), false);
  assert.equal(newSocket.sent.length, 0);

  newSocket.open();
  newSocket.receive({ type: "auth_required" });
  assert.deepEqual(newSocket.sent[0], { type: "auth", access_token: "new-token" });
  newSocket.receive({ type: "auth_ok" });
  const request = newSocket.sent.find(message => message.type === "get_states");
  newSocket.receive({ id: request.id, type: "result", success: true, result: [] });
  await new Promise(resolve => setImmediate(resolve));
  assert.match(elements.devices.children[0].textContent, /No lights or switches/);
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

test("shows understandable connection errors and times out unanswered requests", () => {
  const { elements, timers } = createPage();
  const socket = connect(elements, "http://192.168.1.10:8123", "token", { allowInsecure: true });
  socket.onerror();
  assert.match(elements.status.textContent, /URL, network, TLS/);

  socket.open();
  socket.receive({ type: "auth_required" });
  socket.receive({ type: "auth_ok" });
  const request = socket.sent.find(message => message.type === "get_states");
  const timeout = [...timers.entries()].find(([, timer]) => timer.delay === 15000);
  assert.ok(timeout, "the state request has a timeout");
  timers.delete(timeout[0]);
  timeout[1].callback();
  return Promise.resolve().then(() => {
    assert.match(elements.status.textContent, /request timed out/);
    assert.equal(request.type, "get_states");
  });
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

test("HTML document ends with its actual closing tags", () => {
  assert.match(html, /<\/body>\s*<\/html>\s*$/);
});
