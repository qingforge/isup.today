// The downloads of the daily IP database build (pipeline/fetch-light.sh), with only the network replaced. Pull requests
// download nothing, so this is the one check of that step before it runs for real.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gzipSync} from 'node:zlib';

const script = fileURLToPath(new URL('../../pipeline/fetch-light.sh', import.meta.url));
const skip = process.platform !== 'linux' ? 'the build runs on Linux' : spawnSync('unzip', ['-v']).error ? 'needs unzip' : false;

// Stands in for curl: notes every address, and answers the geolocation downloads with the file of that name in $ANSWERS,
// or with "not found". What the other sources send does not matter here.
const curl = `#!/usr/bin/env bash
while [ $# -gt 0 ]; do
  case $1 in --output | -o) out=$2; shift ;; https://*) url=$1 ;; esac
  shift
done
echo "$url" >> "$ASKED"
case $url in
  'https://www.ip2location.com/download?'*) answer=ip2location.zip ;;
  https://www.ip2location.com/*) answer=none ;;
  https://download.db-ip.com/free/*) answer=\${url##*/} ;;
  https://ipinfo.io/*) answer=ipinfo-lite.csv.gz ;;
  https://atlas.ripe.net/*) echo '{"results":[],"next":null}' > "$out"; exit ;;
  *) [ -z "$out" ] || echo source > "$out"; exit ;;
esac
cp "$ANSWERS/$answer" "$out" 2>/dev/null || { echo 'curl: (22) The requested URL returned error: 404' >&2; exit 22; }
`;

const month = new Date().toISOString().slice(0, 7);
const lastMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 2)).toISOString().slice(0, 7);
const dbip = 'dbip-city-lite.csv.gz', ip2location = 'ip2location-lite-db11.csv', ipinfo = 'ipinfo-lite.csv.gz';
// IP2Location's answer: a zip archive with IP2LOCATION-LITE-DB11.IPV6.CSV, two rows, the second in Los Angeles.
const archive = Buffer.from('UEsDBBQAAAAIAAAAIV7QfhJ1hAAAALoAAAAeAAAASVAyTE9DQVRJT04tTElURS1EQjExLklQVjYuQ1NWXY7PCsIwDMbvgu9QenYj/bem3sau3oYPULSTwmxh7ftj6hTBwxfy+0K+hAM/cYlCWxhQWK2UceR0f4KPdj4evisOjQRjh1/I20ElyLnOraRYw53N1ddQWF7Y+AxbvHkaTX6NS95SbHDJhY3pEdZQiJTuwbRbQmAvNXUOAFpoB3gGoBdeUEsBAh4DFAAAAAgAAAAhXtB+EnWEAAAAugAAAB4AAAAAAAAAAQAAAKSBAAAAAElQMkxPQ0FUSU9OLUxJVEUtREIxMS5JUFY2LkNTVlBLBQYAAAAAAQABAEwAAADAAAAAAAA=', 'base64');
const answers = {'ip2location.zip': archive, [`dbip-city-lite-${month}.csv.gz`]: gzipSync('DB-IP, this month'), 'ipinfo-lite.csv.gz': gzipSync('IPinfo')};
const without = (...names) => Object.fromEntries(Object.entries(answers).filter(([name]) => !names.includes(name)));
const tokens = {IP2LOCATION_TOKEN: 'one', IPINFO_TOKEN: 'two'};

// One build machine: what it keeps in its cache stays from one run to the next.
function machine(t, kept = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ipdb-sources-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const write = (directory, files) => {
    mkdirSync(join(root, directory), {recursive: true});
    for (const [name, content] of Object.entries(files)) writeFileSync(join(root, directory, name), content, {mode: 0o755});
  };
  const read = (...parts) => existsSync(join(root, ...parts)) ? readFileSync(join(root, ...parts), 'latin1') : null;
  write('bin', {curl});
  write('cache', kept);
  let runs = 0;
  return (sent, env = tokens) => {
    const run = `run${++runs}`;
    write(`${run}/answers`, sent);
    const {status, stdout, stderr} = spawnSync('bash', [script, join(root, run, 'src')], {encoding: 'utf8', env: {...env, HOME: root,
      PATH: join(root, 'bin') + delimiter + process.env.PATH, GEO_CACHE: '~/cache', ANSWERS: join(root, run, 'answers'), ASKED: join(root, run, 'asked')}});
    const asked = read(run, 'asked').split('\n').filter(url => /ip2location|db-ip|ipinfo/.test(url));
    return {status, log: stdout + stderr, asked, source: name => read(run, 'src', name)};
  };
}

test('each geolocation database is downloaded once a month, IP2Location from the address it documents', {skip}, t => {
  const build = machine(t, {[dbip]: 'old', [ip2location]: 'old', [ipinfo]: 'old'});
  const first = build(answers);
  assert.equal(first.status, 0, first.log);
  assert.ok(first.asked.includes('https://www.ip2location.com/download?token=one&file=DB11LITECSVIPV6'), first.asked.join('\n'));
  assert.match(first.source(ip2location), /"Los Angeles"/);
  const second = build({});
  assert.equal(second.status, 0, second.log);
  assert.deepEqual(second.asked, []);
  for (const name of [dbip, ip2location, ipinfo]) assert.equal(second.source(name), first.source(name), name);
});

test('while a download fails the build uses the last copy, says so, and asks again on the next run', {skip}, t => {
  const build = machine(t, {[ip2location]: 'old'});
  for (const sent of [without('ip2location.zip'), {...answers, 'ip2location.zip': '<!DOCTYPE html>'}]) {
    const failed = build(sent);
    assert.equal(failed.status, 0, failed.log);
    assert.equal(failed.source(ip2location), 'old');
    assert.match(failed.log, /^::warning::ip2location-lite-db11\.csv /m);
  }
  assert.match(build(answers).source(ip2location), /"Los Angeles"/);
});

test('with no copy either the build stops instead of leaving the database out; without a token it is left out', {skip}, t => {
  for (const [missing, name] of [['ip2location.zip', ip2location], ['ipinfo-lite.csv.gz', ipinfo]]) {
    const stopped = machine(t)(without(missing));
    assert.notEqual(stopped.status, 0, stopped.log);
    assert.match(stopped.log, new RegExp(`^::error::${name} `, 'm'));
  }
  const fork = machine(t, {[ip2location]: 'old'})(answers, {});
  assert.equal(fork.status, 0, fork.log);
  assert.deepEqual(fork.asked.filter(url => !url.includes('db-ip')), []);
  assert.deepEqual([fork.source(ip2location), fork.source(ipinfo)], [null, null]);
});

test('last month\'s DB-IP file serves only until this month\'s is out', {skip}, t => {
  const build = machine(t);
  const early = build({...without(`dbip-city-lite-${month}.csv.gz`), [`dbip-city-lite-${lastMonth}.csv.gz`]: 'DB-IP, last month'});
  assert.equal(early.status, 0, early.log);
  assert.equal(early.source(dbip), 'DB-IP, last month');
  assert.equal(build(answers).source(dbip), answers[`dbip-city-lite-${month}.csv.gz`].toString('latin1'));
});

test('every build saves its copies under a key of its own and starts from the newest ones', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/ipdb.yml', import.meta.url), 'utf8');
  const cache = workflow.split(/\n\s*- name: /).find(step => /path: ~\/\.cache\/ipdb-geo\n/.test(step));
  // GitHub never overwrites a saved key: one key a month would keep what the 1st of the month found until its end.
  assert.match(cache, /key: ipdb-geo-\$\{\{ steps\.geo-month\.outputs\.this \}\}-\$\{\{ github\.run_id \}\}\n/);
  // The two keys saved before that had no run number: January 2027's lacks IP2Location and is passed over, December's has it.
  assert.match(cache, /restore-keys: \|\n\s+ipdb-geo-\$\{\{ steps\.geo-month\.outputs\.this \}\}-\n\s+ipdb-geo-\$\{\{ steps\.geo-month\.outputs\.last \}\}$/);
  assert.match(workflow, /GEO_CACHE: ~\/\.cache\/ipdb-geo\n/);
});
