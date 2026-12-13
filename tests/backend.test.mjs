import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createWeekendServer} from '../server.mjs';

test('SQLite 后端同时提供目的地、攻略和已有往返报价', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'weekend-api-'));
  const legacyFlightFile = join(dir, 'legacy.json');
  const now = () => new Date('2026-11-18T04:00:00Z');
  function leg(date, departureTime, arrivalTime, depAirportCode, arrAirportCode) {
    return {collectedAt:now().toISOString(), flights:[{date, number:'MF8001', departureTime,
      arrivalTime, depAirportCode, arrAirportCode, fare:400, total:480}]};
  }
  await writeFile(legacyFlightFile, JSON.stringify({legs:{
    '2026-11-21/深圳/厦门': {7:{result:leg('2026-11-21','08:00','09:30','SZX','XMN')}},
    '2026-11-22/厦门/深圳': {18:{result:leg('2026-11-22','19:00','20:30','XMN','SZX')}},
  }}));
  let remoteCalls = 0;
  const {server} = await createWeekendServer({
    dbPath:join(dir,'weekend.sqlite'), legacyFlightFile, now,
    fetchLeg: async () => { remoteCalls++; throw Error('不应请求上游'); },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, {recursive:true, force:true});
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = async pathname => {
    const res = await fetch(base + pathname);
    assert.equal(res.status, 200);
    return res.json();
  };
  const health = await get('/api/health');
  assert.equal(health.storage, 'sqlite');
  const catalog = await get('/api/destinations');
  assert.equal(catalog.destinations.length, 435);
  const overseas = catalog.destinations.filter(city => city.country);
  assert.equal(new Set(overseas.map(city => city.country)).size, 13);
  assert.equal(new Set(overseas.flatMap(city => city.airports)).size, 394);
  assert.equal(overseas.length, 383);
  assert.equal(overseas.filter(city => city.cover).length, 53);
  for (const city of ['釜山','福冈','新加坡','帝力','济州岛','首尔','清州','东京','大阪','亚庇']) {
    const entry = catalog.destinations.find(item => item.city === city);
    assert.ok(entry?.cover);
    assert.equal((await get('/api/guides/' + entry.id)).guide.days.length, 2);
  }
  assert.equal(catalog.destinations.find(city => city.id === 'xiamen').cover, '/images/xiamen.webp');
  const {guide} = await get('/api/guides/xiamen');
  assert.equal(guide.days.length, 2);
  assert.equal(guide.compactDays.length, 2);
  assert.ok(guide.routeDetails[guide.days[0].title].legs.length);
  assert.equal((await fetch(base + '/api/guides/unknown')).status, 404);
  const query = await fetch(base + '/api/search', {method:'POST', body:JSON.stringify({
    origin:'深圳', destinations:['厦门'], outDate:'2026-11-21', backDate:'2026-11-22',
    earliest:'07:00', returnEarliest:'18:00', cacheOnly:true,
  })});
  assert.equal(query.status, 200);
  assert.equal((await query.json()).results.厦门.options[0].total, 960);
  assert.equal(remoteCalls, 0);
});

test('流式查询先返回缓存，慢线路不阻塞其他城市，重复查询不再请求上游', {timeout:5000}, async t => {
  const now = () => new Date('2026-11-18T04:00:00Z');
  const slow = Promise.withResolvers();
  const calls = [];
  const {server} = await createWeekendServer({
    dbPath:':memory:', legacyFlightFile:null, now,
    fetchLeg: async (from, to, date) => {
      calls.push([from, to]);
      if (to === '桂林') await slow.promise;
      const outbound = from === '深圳';
      const codes = {深圳:'SZX', 厦门:'XMN', 成都:'CTU', 桂林:'KWL'};
      return {collectedAt:now().toISOString(), flights:[{date, number:'MF8001',
        departureTime:outbound ? '09:00' : '19:00', arrivalTime:outbound ? '11:00' : '21:00',
        depAirportCode:codes[from], arrAirportCode:codes[to], fare:400, total:480}]};
    },
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => {
    slow.resolve();
    server.closeAllConnections();
    server.close();
  });
  const search = destinations => fetch('http://127.0.0.1:' + server.address().port + '/api/search', {
    method:'POST', headers:{Accept:'application/x-ndjson'},
    body:JSON.stringify({origin:'深圳', destinations, outDate:'2026-11-21', backDate:'2026-11-22',
      earliest:'07:00', returnEarliest:'18:00'}),
  });
  await (await search(['厦门'])).text();
  const cities = ['桂林','成都','厦门'];
  const response = await search(cities);
  assert.match(response.headers.get('content-type'), /ndjson/);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  async function next() {
    while (!buffer.includes('\n')) {
      const {done, value} = await reader.read();
      assert.equal(done, false);
      buffer += value;
    }
    const [line, ...rest] = buffer.split('\n');
    buffer = rest.join('\n');
    return JSON.parse(line);
  }
  const first = await next();
  assert.equal(first.cached, true);
  assert.equal(first.results.厦门.best.total, 960);
  assert.equal((await next()).results.成都.status, 'success');
  slow.resolve();
  assert.equal((await next()).results.桂林.status, 'success');
  assert.equal((await reader.read()).done, true);
  const repeated = JSON.parse(await (await search(cities)).text());
  assert.equal(Object.keys(repeated.results).length, 3);
  assert.equal(calls.length, 6);
});
