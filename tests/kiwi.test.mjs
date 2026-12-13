import test from 'node:test';
import assert from 'node:assert/strict';
import {parseKiwi,decodeKiwi} from '../kiwi.mjs';
import {runSearchBatch} from '../search-batch.mjs';
import {openTemporaryFares} from '../temporary-fares.mjs';

function quote(back=false) {
  const s = {from:back?'DMK':'SZX',to:back?'SZX':'DMK',flightNumber:'FD597',cabinClass:'Economy',
    departureTime:back?'2026-12-20T19:00:00':'2026-12-18T23:55:00',
    arrivalTime:back?'2026-12-20T22:50:00':'2026-12-19T01:50:00'};
  return {currency:'CNY',passengers:{adults:1,children:0,infants:0},itineraries:[
    {tripType:'oneway',price:back?1227:1551,bookingUrl:'https://kiwi.com/u/test',
      outbound:{stops:0,segments:[s]}}]};
}
const read=data=>parseKiwi(data,'深圳','曼谷','2026-12-18');
test('Kiwi SSE and JSON, one-way CNY only, no invented tax',()=>{
  const json=JSON.stringify({result:{content:[{text:JSON.stringify(quote())}]}});
  for(const body of [json,'event: message\r\ndata: '+json+'\r\n\r\n']){
    const [f]=read(decodeKiwi(body)).flights;
    assert.equal(f.nextDay,true);
    assert.equal(f.fare,null);
    assert.equal(f.total,1551);
  }
  for(const change of [d=>d.currency='USD',d=>d.itineraries=[],(_,t)=>t.price=0,
    (_,t)=>t.bookingUrl='https://kiwi.com.fake.org/',(_,t)=>t.outbound.stops=1,
    (_,t,s)=>s.from='CAN',(_,t,s)=>s.departureTime='2026-12-19T01:00:00']){
    const d=quote(),t=d.itineraries[0];
    change(d,t,t.outbound.segments[0]);
    assert.throws(()=>read(d),{code:'INTERNATIONAL_EMPTY'});
  }
});
test('Kiwi after provider failure, late Friday, same airport and Sunday cutoff',async()=>{
  for(const returnEarliest of ['18:00','20:00']){
    const job={query:{origin:'深圳',destinations:['曼谷'],outDate:'2026-12-18',backDate:'2026-12-20',
      earliest:'21:00',returnEarliest},results:{曼谷:{}},completed:0};
    await runSearchBatch(job,{fetchLeg:async()=>{throw Error('限流')},
      fetchAlternateLeg:async(a,b,date)=>{
        const d=quote(a==='曼谷');
        if(date==='2026-12-19') d.itineraries[0].outbound.segments[0].departureTime='2026-12-19T11:00:00';
        return parseKiwi(d,a,b,date);
      }});
    const item=job.results.曼谷;
    if(returnEarliest==='18:00'){
      assert.equal(item.best.total,2778);
      assert.equal(item.best.fare,null);
      assert.equal(item.options.length,1);
    }else assert.equal(item.status,'no_match');
  }
});
test('Kiwi cache shares concurrent requests and expires in 15 minutes',async()=>{
  let count=0,expires;
  const cache=openTemporaryFares({getLeg:()=>null,saveLeg:(_,v,e)=>expires=e},
    async()=>{count++;return read(quote())},()=>new Date('2026-12-13T12:00:00Z'));
  const get=()=>cache.get('深圳','曼谷','2026-12-18',{});
  await Promise.all([get(),get()]);
  assert.equal(count,1);
  assert.equal(expires,'2026-12-13T12:15:00.000Z');
});
