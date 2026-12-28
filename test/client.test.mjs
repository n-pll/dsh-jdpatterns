// client 半契约回归：__ModuleLoader__.load 自注册 + settings.section 槽注册形态。
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const PLUGIN_DIR = dirname(dirname(fileURLToPath(import.meta.url)));

function loadClientBundle() {
  const source = readFileSync(join(PLUGIN_DIR, "lib/client.js"), "utf8");
  const registrations = [];
  const sandbox = {
    window: { __ModuleLoader__: { load(definition) { registrations.push(definition); } } },
    console,
  };
  vm.runInNewContext(source, sandbox);
  return registrations;
}

test("client：bundle 自注册 id 匹配包名并注册 settings.section 槽", () => {
  const registrations = loadClientBundle();
  assert.equal(registrations.length, 1);
  const definition = registrations[0];
  assert.equal(definition.id, "dsh-jdpatterns");
  assert.equal(typeof definition.factory, "function");
  const exported = definition.factory((name) => {
    if (name === "react") return { createElement: () => ({}) };
    throw new Error(`unexpected require: ${name}`);
  });
  assert.deepEqual(Array.from(exported.inject), ["slots"]);
  assert.equal(typeof exported.apply, "function");
  let injectedSlot = null;
  let registration = null;
  let component = null;
  const ctx = {
    slots: {
      inject(slotName, fn) { injectedSlot = slotName; return fn(); },
      register(options, comp) { registration = options; component = comp; return () => {}; },
    },
  };
  exported.apply(ctx);
  assert.equal(injectedSlot, "settings.section");
  assert.equal(registration.name, "settings.section");
  assert.equal(registration.id, "jdpatterns");
  assert.equal(registration.order, 200);
  assert.equal(typeof registration.label, "function");
  assert.equal(registration.label(), "设计模式参考库");
  assert.equal(typeof component, "function");
});

