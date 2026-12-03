'use strict';
// node --test tests/
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');

const { createGuard, install, looksLikeLoginComplete, PENDING_MS } = require('../app-shim/login-guard.js');

const AUTH = 'https://api.granola.ai/v1/auth?dev=false&platform=Windows&sign_in_click_id=abc&code_challenge=x';
const AUTH_NO_ID = 'https://api.granola.ai/v1/auth?dev=false&platform=Windows&code_challenge=x';
const DONE = 'granola://login-complete?code=c0de&signInClickId=abc';

function clock() {
  let t = 1_000_000;
  return { now: () => t, advance: (ms) => { t += ms; } };
}

function fakeElectron() {
  const app = new EventEmitter();
  const opened = [];
  const shell = { openExternal: async (url) => { opened.push(url); } };
  return { app, shell, opened };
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

test('a sign-in with an id needs exactly that id: mismatched, missing or empty ids are rejected', () => {
  const g = createGuard();
  g.noteExternalOpen(AUTH);
  assert.equal(g.reject('granola://login-complete?code=c0de&signInClickId=other'), true);
  assert.equal(g.reject('granola://login-complete?code=c0de'), true);
  assert.equal(g.reject('granola://login-complete?code=c0de&signInClickId='), true);
  assert.equal(g.reject('granola://login-complete?code=c0de&signInClickId=ABC'), true);
  assert.equal(g.pendingCount, 1);
  assert.equal(g.reject(DONE), false);
});

test('a sign-in without an id (the app never set one) takes any link', () => {
  const g = createGuard();
  g.noteExternalOpen(AUTH_NO_ID);
  assert.equal(g.reject('granola://login-complete?code=c0de'), false);
  g.noteExternalOpen(AUTH_NO_ID);
  assert.equal(g.reject('granola://login-complete?code=c0de&signInClickId=whatever'), false);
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

test('canonical spellings pass with a pending sign-in', () => {
  for (const link of [DONE, 'granola://login-complete/?code=c0de&signInClickId=abc', 'granola-dev://login-complete?code=c0de&signInClickId=abc']) {
    const g = createGuard();
    g.noteExternalOpen(AUTH);
    assert.equal(g.reject(link), false, link);
  }
});

test('other spellings of login-complete are rejected even with a pending sign-in', () => {
  const variants = [
    'granola:login-complete?code=c0de&signInClickId=abc',
    'granola:/login-complete?code=c0de&signInClickId=abc',
    'granola:///login-complete?code=c0de&signInClickId=abc',
    'GRANOLA://login-complete?code=c0de&signInClickId=abc',
    'granola://LOGIN-COMPLETE?code=c0de&signInClickId=abc',
    'Granola-Dev://Login-Complete?code=c0de&signInClickId=abc',
    'granola://login%2Dcomplete?code=c0de&signInClickId=abc',
    'granola%3A%2F%2Flogin-complete%3Fcode%3Dc0de%26signInClickId%3Dabc',
    'granola://login-complete/extra?code=c0de&signInClickId=abc',
    'granola://login-completed?code=c0de&signInClickId=abc',
    ' granola://login-complete?code=c0de&signInClickId=abc',
    'granola:\\\\login-complete?code=c0de&signInClickId=abc',
    'granola://user@login-complete?code=c0de&signInClickId=abc',
    'granola://user:pw@login-complete?code=c0de&signInClickId=abc',
    'granola://login-complete:8080?code=c0de&signInClickId=abc',
    'granola://x.login-complete?code=c0de&signInClickId=abc',
    'granola://%6Cogin-complete?code=c0de&signInClickId=abc',
    'granola://%6cogin-complete?code=c0de&signInClickId=abc',
    'granola://open/login-complete?code=c0de&signInClickId=abc',
  ];
  for (const link of variants) {
    assert.equal(looksLikeLoginComplete(link), true, link);
    const g = createGuard();
    g.noteExternalOpen(AUTH);
    assert.equal(g.reject(link), true, link);
    assert.equal(g.pendingCount, 1, link); // a rejected variant does not use up the sign-in
  }
});

test('raw and decoded views: links Granola parses differently from their decoded form are dropped', () => {
  for (const link of [
    'granola://login-complete%40evil?code=c0de&signInClickId=abc',   // raw host login-complete%40evil, decoded host evil
    'granola://a%2F@login-complete?code=c0de&signInClickId=abc',     // raw userinfo a%2F, host login-complete
    'granola://evil%40login-complete?code=c0de&signInClickId=abc',
    'granola://login%2Dcomplete@x?code=c0de&signInClickId=abc',
    'granola://login-complete%3A8080?code=c0de&signInClickId=abc',
    'granola://login-complete%2F..%2Fx?code=c0de&signInClickId=abc',
    'granola://op%65n?path=/x',                                     // hosts differ: not classifiable with confidence
  ]) {
    const g = createGuard();
    g.noteExternalOpen(AUTH);
    assert.equal(g.reject(link), true, link);
    assert.equal(g.pendingCount, 1, link);
  }
});

test('a canonical link may percent-encode its query', () => {
  const g = createGuard();
  g.noteExternalOpen(AUTH);
  assert.equal(g.reject('granola://login-complete?code=a%2Fb%40c&signInClickId=abc'), false);
});

test('drops granola: links that do not parse or carry userinfo or a port', () => {
  const g = createGuard();
  g.noteExternalOpen(AUTH);
  for (const link of ['granola://[', 'granola-dev://[', 'GRANOLA://user@open?path=/x', 'granola://open:443?path=/x']) {
    assert.equal(g.reject(link), true, link);
  }
  assert.equal(g.pendingCount, 1);
});

test('leaves other links and arguments alone', () => {
  const g = createGuard();
  for (const url of ['granola://open?path=/x', 'granola://join-list?id=1', '--some-flag', '/usr/bin/granola', 'https://x.example/', 'https://x.example/?next=granola://login-complete']) {
    assert.equal(g.reject(url), false, url);
  }
});

test('cold start: every login-complete argument is removed from process.argv', () => {
  const { app, shell } = fakeElectron();
  const argv = ['/opt/granola', '--ozone-platform-hint=auto', DONE, 'granola:login-complete?code=1', 'GRANOLA://LOGIN-COMPLETE', 'granola://user@login-complete?code=1', 'granola://%6Cogin-complete', 'granola://[', 'granola://open?path=/x'];
  install({ app, shell }, { argv, log: () => {} });
  assert.deepEqual(argv, ['/opt/granola', '--ozone-platform-hint=auto', 'granola://open?path=/x']);
});

test('second-instance: rejected links are stripped before Granola\'s listener reads argv', async () => {
  const { app, shell, opened } = fakeElectron();
  install({ app, shell }, { argv: [], log: () => {} });

  const seen = [];
  app.on('second-instance', (_e, argv) => seen.push([...argv]));

  app.emit('second-instance', {}, ['/opt/granola', DONE]);
  assert.deepEqual(seen.pop(), ['/opt/granola']);

  await shell.openExternal(AUTH);
  assert.deepEqual(opened, [AUTH]);
  app.emit('second-instance', {}, ['/opt/granola', 'granola:login-complete?code=c0de&signInClickId=abc', DONE]);
  assert.deepEqual(seen.pop(), ['/opt/granola', DONE]);
  app.emit('second-instance', {}, ['/opt/granola', DONE]);
  assert.deepEqual(seen.pop(), ['/opt/granola']);
});

test('open-url: rejected links never reach Granola\'s listener', async () => {
  const { app, shell } = fakeElectron();
  install({ app, shell }, { argv: [], log: () => {} });

  const seen = [];
  const listener = (_e, url) => seen.push(url);
  app.on('open-url', listener);
  let prevented = 0;
  const event = { preventDefault: () => { prevented++; } };

  app.emit('open-url', event, DONE);
  assert.deepEqual(seen, []);
  assert.equal(prevented, 1);

  app.emit('open-url', event, 'granola://open?path=/x');
  await shell.openExternal(AUTH);
  app.emit('open-url', event, 'granola://login-complete?code=c0de&signInClickId=other');
  app.emit('open-url', event, DONE);
  assert.deepEqual(seen, ['granola://open?path=/x', DONE]);

  // removeListener finds the wrapped listener.
  app.removeListener('open-url', listener);
  assert.equal(app.listenerCount('open-url'), 0);
});
