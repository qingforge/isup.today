import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pastedHost, queryTools} from '../../public/query-target.js';

const links = query => queryTools(query).map(([tool, params]) => [tool, ...Object.values(params)].join(' '));

test('a pasted URL or host:port gives its host; everything else is left alone', () => {
  assert.deepEqual(pastedHost('https://github.com:443/a?b#c'), {host: 'github.com', port: 443});
  assert.deepEqual(pastedHost(' https://例子.测试/path '), {host: '例子.测试'});
  assert.deepEqual(pastedHost('github.com:22'), {host: 'github.com', port: 22});
  assert.deepEqual(pastedHost('8.8.8.8:53'), {host: '8.8.8.8', port: 53});
  assert.deepEqual(pastedHost('[2606:4700::1111]:443'), {host: '2606:4700::1111', port: 443});
  assert.deepEqual(pastedHost('www.bbc.co.uk/news'), {host: 'www.bbc.co.uk'});
  // URL parsing would turn this into 8.1.1.1, another address.
  assert.deepEqual(pastedHost('010.1.1.1:53'), {host: '010.1.1.1', port: 53});
  for (const text of ['github.com', '_dmarc.google.com', '2606:4700::1111', '8.8.8.0/24', '2001:db8::/32', 'AS13335', 'ftp://x.com', 'https://user:pass@x.com/', 'two words/x', '']) {
    assert.deepEqual(pastedHost(text), {host: text}, text);
  }
});

test('search opens the tools that fit what was typed', () => {
  assert.deepEqual(links('as13335'), ['asn AS13335', 'bgp AS13335']);
  assert.deepEqual(links('1.1.1.0/24'), ['bgp 1.1.1.0/24', 'cidr 1.1.1.0/24']);
  assert.deepEqual(links('2606:4700::/32'), ['bgp 2606:4700::/32', 'cidr 2606:4700::/32']);
  assert.deepEqual(links('8.8.8.8'), ['ip 8.8.8.8', 'gping 8.8.8.8', 'bgp 8.8.8.8']);
  assert.deepEqual(links('github.com'), ['reach github.com', 'dns github.com', 'http github.com', 'gping github.com', 'whois github.com']);
  assert.deepEqual(links('https://github.com/x'), ['reach https://github.com/x', 'dns github.com', 'http https://github.com/x', 'gping github.com', 'whois github.com']);
  assert.deepEqual(links('github.com:22')[0], 'port github.com 22');
  for (const text of ['', 'claude', 'as', 'AS0', '1.1.1.0/33', 'ap-south-1', 'status page', '1.2.3']) assert.deepEqual(links(text), [], text);
});
