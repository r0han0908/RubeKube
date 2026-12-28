const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = vm.createContext({});
const read = f => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
vm.runInContext(read('scenarios.js') + '\n' + read('engine.js'), context);
const labs = vm.runInContext('scenarios', context);
const makeState = vm.runInContext('labState', context);
const exec = vm.runInContext('runCommand', context);
const done = vm.runInContext('allDone', context);
for (const lab of labs) {
  test(lab.title + ': diagnosis, correct fix, verification', () => {
    const state = makeState();
    assert.equal(done(state), false);
    exec(lab.verify, lab, state);
    assert.equal(state.verified, false);
    exec(lab.diagnostic, lab, state);
    assert.equal(state.diagnosed, true);
    exec(lab.fix, lab, state);
    if (lab.secondFix) {
      assert.equal(state.fixed, false);
      exec(lab.secondFix, lab, state);
    }
    assert.equal(state.fixed, true);
    assert.equal(state.verified, false);
    exec(lab.verify, lab, state);
    assert.equal(done(state), true);
  });
  test(lab.title + ': invalid command does not fix incident', () => {
    const state = makeState();
    exec('kubectl delete namespace production', lab, state);
    assert.equal(state.fixed, false);
    exec('rm -rf /', lab, state);
    assert.equal(state.fixed, false);
  });
}
