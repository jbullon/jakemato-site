"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require("node:path").join(__dirname, "../assets/theme.js"), "utf8");
const key = "jakemato-theme";
const makePage = (storage, blocked = false) => {
  const root = { dataset: {} };
  const handlers = {}, docEvents = {}, buttonEvents = {};
  const button = { hidden: true, textContent: "", addEventListener: (name, fn) => { buttonEvents[name] = fn; } };
  const context = {
    document: {
      documentElement: root,
      readyState: "loading",
      querySelectorAll: () => [button],
      addEventListener: (name, fn) => { docEvents[name] = fn; }
    },
    localStorage: {
      getItem: k => { if (blocked) throw Error("Storage unavailable"); return storage[k] || null; },
      setItem: (k,v) => { if (blocked) throw Error("Storage unavailable"); storage[k] = v; }
    },
    window: { addEventListener: (name, fn) => { handlers[name] = fn; } }
  };
  vm.runInNewContext(source, context);
  docEvents.DOMContentLoaded();
  return { root, button, click: buttonEvents.click, storageEvent: handlers.storage };
};
const storage = {};
let a = makePage(storage);
assert.equal(a.root.dataset.theme, "light");
assert.equal(a.button.textContent,"Dark mode");
assert.equal(a.button.hidden,false);
a.click();
assert.equal(a.root.dataset.theme,"dark");
assert.equal(storage[key],"dark");
assert.equal(a.button.textContent,"Light mode");
const b = makePage(storage);
assert.equal(b.root.dataset.theme,"dark");
assert.equal(b.button.textContent,"Light mode");
b.click();
assert.equal(storage[key],"light");
a.storageEvent({key,newValue:"light"});
assert.equal(a.root.dataset.theme,"light");
assert.equal(a.button.textContent,"Dark mode");
const c = makePage({}, true);
c.click();
assert.equal(c.root.dataset.theme,"dark");
assert.equal(c.button.textContent,"Light mode");
const invalid = makePage({[key]:"unknown"});
assert.equal(invalid.root.dataset.theme,"light");
console.log("PASS: theme toggle, same-origin persistence, storage events, invalid values, blocked storage");
