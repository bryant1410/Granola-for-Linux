'use strict';
// node --test tests/
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');

const { createGuard, install, PENDING_MS } = require('../app-shim/login-guard.js');

const AUTH = 'https://api.granola.ai/v1/auth?dev=false&platform=Windows&sign_in_click_id=abc&code_challenge=x';
const DONE = 'granola://login-complete?code=c0de&signInClickId=abc';

function clock() {
  let t = 1_000_000;
  return { now: () => t, advance: (ms) => { t += ms; } };
}

test('rejects login-complete when the app started no sign-in', () => {
  const g = createGuard();
  assert.equal(g.reject(DONE), true);
  assert.equal(g.reject('granola://login-complete?code=c0de'), true);
  assert.equal(g.reject('granola-dev://login-complete?code=c0de'), true);
});

test('accepts one login-complete after the app opens its sign-in page', () => {
  const g = createGuard();
  g.noteExternalOpen(AUTH);
  assert.equal(g.pendingCount, 1);
  assert.equal(g.reject(DONE), false);
  // The pending sign-in is used up: a replay is rejected.
  assert.equal(g.reject(DONE), true);
});

test('expires a pending sign-in after 10 minutes', () => {
  const c = clock();
  const g = createGuard({ now: c.now });
  g.noteExternalOpen(AUTH);
  c.advance(PENDING_MS + 1);
  assert.equal(g.reject(DONE), true);

  g.noteExternalOpen(AUTH);
  c.advance(PENDING_MS - 1);
  assert.equal(g.reject(DONE), false);
});

test('a sign-in click id on both sides must match', () => {
  const g = createGuard();
  g.noteExternalOpen(AUTH);
  assert.equal(g.reject('granola://login-complete?code=c0de&signInClickId=other'), true);
  assert.equal(g.reject('granola://login-complete?code=c0de'), false);
});

test('only Granola auth URLs start a sign-in', () => {
  const g = createGuard();
  for (const url of [
    'https://api.granola.ai/v1/auth-handoff-complete?sign_in_click_id=abc',
    'https://api.granola.ai.evil.example/v1/auth?sign_in_click_id=abc',
    'http://api.granola.ai/v1/auth?sign_in_click_id=abc',
    'https://evil.example/v1/auth?sign_in_click_id=abc',
    'not a url',
  ]) g.noteExternalOpen(url);
  assert.equal(g.pendingCount, 0);
  assert.equal(g.reject(DONE), true);
});

test('leaves other links alone', () => {
  const g = createGuard();
  for (const url of ['granola://open?path=/x', 'granola://join-list?id=1', '--some-flag', '/usr/bin/granola', 'https://x.example/']) {
    assert.equal(g.reject(url), false, url);
  }
});

test('install strips rejected links from second-instance argv before other listeners', async () => {
  const app = new EventEmitter();
  const opened = [];
  const shell = { openExternal: async (url) => { opened.push(url); } };
  install({ app, shell }, { log: () => {} });

  const seen = [];
  app.on('second-instance', (_e, argv) => seen.push([...argv]));

  app.emit('second-instance', {}, ['/opt/granola', DONE]);
  assert.deepEqual(seen.pop(), ['/opt/granola']);

  await shell.openExternal(AUTH);
  assert.deepEqual(opened, [AUTH]);
  app.emit('second-instance', {}, ['/opt/granola', DONE]);
  assert.deepEqual(seen.pop(), ['/opt/granola', DONE]);
});
