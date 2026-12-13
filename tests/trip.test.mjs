import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTrip} from '../trip.mjs';
import {compareInternational} from '../international.mjs';
import {combine} from '../live.mjs';

const flight={
  '@type':'Flight',flightNumber:'FD597',isNonstop:true,estimatedFlightDuration:'PT2H55M',
  departureAirport:{'@id':'https://us.trip.com/flights/#airport/SZX'},
  arrivalAirport:{'@id':'https://us.trip.com/flights/#airport/DMK'},
  departureTime:'2026-12-18T15:55:00.000Z',arrivalTime:'2026-12-18T17:50:00.000Z',
  offers:{price:1403,priceCurrency:'CNY',availability:'https://schema.org/InStock',
    url:'https://us.trip.com/flights/example/?ddate=2026-12-18&flighttype=s&recentviewflt=fd597&recentviewprice=1403&dairportcode=SZX&aairportcode=DMK',
    validFrom:'2026-12-13',priceValidUntil:'2026-12-14'}
};
const parse=rows=>parseTrip('<script type="application/ld+json">'+JSON.stringify({'@graph':rows})+'</script>',
  'SZX','DMK',new Date('2026-12-13T03:00:00Z'));
test('Trip.com only pairs an in-stock nonstop offer with its own flight and local date',()=>{
  const rows=[{...flight,isNonstop:false,offers:{...flight.offers,price:1110}},flight];
  const [f]=parse(rows);
  assert.equal(parse(rows).length,1);
  assert.deepEqual([f.number,f.date,f.departureTime,f.arrivalTime,f.nextDay,f.total],['FD597','2026-12-18','23:55','01:50',true,1403]);
  assert.equal(parse([{...flight,estimatedFlightDuration:'PT5H55M'}]).length,0);
  assert.equal(parse([{...flight,arrivalTime:'2026-12-18T18:50:00.000Z'}])[0].arrivalTime,'01:50');
  for(const changes of [{priceCurrency:'USD'},{price:1},{priceValidUntil:'2026-12-12'},
    {url:flight.offers.url.replace('flighttype=s','flighttype=d')},
    {url:flight.offers.url.replace('us.trip.com','us.trip.com.fake')},
    {url:flight.offers.url.replace('fd597','fd596')},{url:flight.offers.url.replace('12-18','12-19')}]){
    assert.equal(parse([{...flight,offers:{...flight.offers,...changes}}]).length,0);
  }
});
test('same flight uses cheapest valid provider before budget filtering, preserving separate booking links',async()=>{
  const f={...parse([flight])[0],origin:'深圳',destination:'曼谷'};
  const provider=overrides=>async()=>({flights:[{...f,...overrides}]});
  const failure=async()=>{throw Error('无数据')};
  const kiwi=provider({platform:'Kiwi.com',total:1551});
  const leg=await compareInternational('深圳','曼谷',f.date,[kiwi,provider({}),failure,provider({date:'2026-12-19',total:1})]);
  assert.equal(leg.flights.length,1);
  const back={flights:[{...f,number:'FD596',depAirportCode:'DMK',arrAirportCode:'SZX',date:'2026-12-20',
    nextDay:false,departureTime:'19:00',arrivalTime:'22:50',total:1227,platform:'Kiwi.com',url:'https://kiwi.com/u/example'}]};
  const plan=combine(leg,back,'21:00',undefined,'18:00').best;
  assert.equal(plan.total,2630);
  assert.equal(plan.outbound.platform,'Trip.com');
  assert.equal(plan.inbound.platform,'Kiwi.com');
  assert.notEqual(plan.outbound.url,plan.inbound.url);
  const fallback=await compareInternational('深圳','曼谷',f.date,[failure,kiwi]);
  assert.equal(combine(fallback,back,'21:00',undefined,'18:00').best.total,2778);
  await assert.rejects(compareInternational('深圳','曼谷',f.date,[failure]),{code:'INTERNATIONAL_EMPTY'});
});
