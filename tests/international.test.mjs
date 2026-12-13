import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTongchengInternational} from '../tongcheng-international.mjs';
import {friendlyError} from '../live.mjs';
import {runSearchBatch} from '../search-batch.mjs';
import {internationalBookingUrl} from '../dist/flight-links.js';

function parse(rows) {
  const payload = [{data:1},{'iflight-list':2},{departureCode:3,arrivalCode:4,date:5,flights:6},
    'SZX','BKK','2026-12-19',[]];
  for (const row of rows) {
    const fields = Object.fromEntries(Object.entries(row).map(([k,v])=>[k,payload.push(v)-1]));
    payload[6].push(payload.push(fields)-1);
  }
  return parseTongchengInternational('<script id="__NUXT_DATA__">'+JSON.stringify(payload)+'</script>',
    {origin:'深圳',destination:'曼谷',date:'2026-12-19',collectedAt:new Date()});
}

test('同程空列表、解析异常和只有中转是三种不同情况',()=>{
  assert.throws(()=>parse([]),{code:'INTERNATIONAL_EMPTY'});
  assert.throws(()=>parse([{transferCount:0}]),{code:'INTERNATIONAL_INCOMPLETE'});
  assert.deepEqual(parse([{transferCount:1}]),[]);
  const [flight]=parse([{transferCount:0,flightNo:'ZH9999',cabinName:'经济舱',depCityName:'深圳',
    depAirport:'SZX',arrAirport:'DMK',departTime:'02:30',arriveTime:'05:40',departDate:'2026-12-19',
    arriveDate:'2026-12-19',ticketPrice:560,tax:240,totalPrice:800}]);
  assert.equal(flight.total,800);
});
test('飞猪额度用完且同程未返回航班数据时，保留两项原因',async()=>{
  const job={query:{origin:'深圳',destinations:['曼谷'],outDate:'2026-12-18',backDate:'2026-12-20',
    earliest:'21:00',returnEarliest:'18:00'},completed:0,results:{曼谷:{city:'曼谷'}}};
  await runSearchBatch(job,{fetchLeg:async()=>{throw Object.assign(Error(friendlyError('429 Trial limit reached')),
    {code:'FLYAI_RATE_LIMIT'})},fetchAlternateLeg:async()=>parse([])});
  const item=job.results.曼谷;
  assert.equal(item.status,'error');
  assert.equal(item.alternateCode,'INTERNATIONAL_EMPTY');
  assert.match(item.message,/额度已用完.*同程未返回/);
  assert.equal(new URL(internationalBookingUrl('曼谷','深圳','2026-12-20')).searchParams.get('para'),
    'BKK*SZX*2026-12-20**OW*1_0_0*Y|S|C|F');
});
