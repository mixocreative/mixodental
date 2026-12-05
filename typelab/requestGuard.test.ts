import { describe, expect, it } from 'vitest';
import { refuseRequest } from './requestGuard.mjs';

const server = { port: 6705, lan: false, token: 'secret' };

describe('who may call the lab server (requestGuard)', () => {
  it('serves the lab page itself: own host, own origin, no token needed for a write', () => {
    expect(refuseRequest({ method: 'POST', host: '127.0.0.1:6705', origin: 'http://127.0.0.1:6705' }, server)).toBeNull();
    expect(refuseRequest({ method: 'POST', host: 'localhost:6705', origin: 'http://localhost:6705' }, server)).toBeNull();
  });

  it('refuses a write from another web page, even one aimed at this machine', () => {
    expect(refuseRequest({ method: 'POST', host: '127.0.0.1:6705', origin: 'https://example.com' }, server)).toMatch(/own page/);
    expect(refuseRequest({ method: 'POST', host: '127.0.0.1:6705', origin: 'http://127.0.0.1:5173' }, server)).toMatch(/own page/);
    expect(refuseRequest({ method: 'POST', host: '127.0.0.1:6705', origin: 'null' }, server)).toMatch(/own page/);
  });

  it('refuses a host that is not this machine and port (a renamed address)', () => {
    expect(refuseRequest({ method: 'GET', host: 'evil.example:6705' }, server)).toMatch(/answers only on/);
    expect(refuseRequest({ method: 'GET', host: '127.0.0.1:9999' }, server)).toMatch(/answers only on/);
    expect(refuseRequest({ method: 'GET', host: '' }, server)).toMatch(/no host/);
  });

  it('lets a program with no origin read, but write only with the session token', () => {
    expect(refuseRequest({ method: 'GET', host: '127.0.0.1:6705' }, server)).toBeNull();
    expect(refuseRequest({ method: 'POST', host: '127.0.0.1:6705' }, server)).toMatch(/session token/);
    expect(refuseRequest({ method: 'POST', host: '127.0.0.1:6705', token: 'wrong' }, server)).toMatch(/session token/);
    expect(refuseRequest({ method: 'POST', host: '127.0.0.1:6705', token: 'secret' }, server)).toBeNull();
  });

  it('under --lan accepts the network address and an origin on the same port, and still guards writes', () => {
    const lan = { ...server, lan: true };
    expect(refuseRequest({ method: 'GET', host: '192.168.1.20:6705' }, lan)).toBeNull();
    expect(refuseRequest({ method: 'POST', host: '192.168.1.20:6705', origin: 'http://192.168.1.20:6705' }, lan)).toBeNull();
    expect(refuseRequest({ method: 'POST', host: '192.168.1.20:6705', origin: 'http://192.168.1.20:80' }, lan)).toMatch(/own page/);
    expect(refuseRequest({ method: 'POST', host: '192.168.1.20:6705' }, lan)).toMatch(/session token/);
  });
});
