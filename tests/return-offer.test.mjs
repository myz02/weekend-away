import test from 'node:test';
import assert from 'node:assert/strict';
import {recommendedPlan} from '../dist/weekend-window.js';
import {roundOffer} from '../round-offer.mjs';
const a={date:'2026-12-26',international:true,departureTime:'07:40',arrivalTime:'10:05',depAirportCode:'PVG',arrAirportCode:'CJU',number:'9C8569',departureDateTime:'2026-12-26 07:40:00',arrivalDateTime:'2026-12-26 10:05:00'};
const b={date:'2026-12-27',international:true,departureTime:'22:20',arrivalTime:'23:05',depAirportCode:'CJU',arrAirportCode:'PVG',number:'9C8568',departureDateTime:'2026-12-27 22:20:00',arrivalDateTime:'2026-12-27 23:05:00'};
const plan={outbound:a,inbound:b,total:2583};
test('Jeju: prefer 22:20 over paying 344 for five minutes, preserve early departure',()=>{
  const late={...plan,total:2927,inbound:{...b,departureTime:'22:25'}};
  const short={...plan,total:2120,outbound:{...a,arrivalTime:'22:40'}};
  assert.equal(recommendedPlan([short,late,plan],'flight'),plan);
});
test('full return fare must match both flights, airports, dates, currency and merchant',()=>{
  const leg=f=>({stops:0,segments:[{from:f.depAirportCode,to:f.arrAirportCode,cabinClass:'Economy',
    flightNumber:f.number,departureTime:f.departureDateTime.replace(' ','T'),arrivalTime:f.arrivalDateTime.replace(' ','T')}]});
  const row={tripType:'return',price:2558,bookingUrl:'https://kiwi.com/u/test',outbound:leg(a),inbound:leg(b)};
  const data={currency:'CNY',passengers:{adults:1,children:0,infants:0},itineraries:[row]};
  assert.equal(roundOffer(data,plan).total,2558);
  assert.equal(roundOffer({...data,currency:'USD'},plan),null);
  for(const changes of [{inbound:leg({...b,number:'HO1374'})},{bookingUrl:'https://kiwi.com.example/'},
    {inbound:leg({...b,departureDateTime:'2026-12-28 22:20:00'})},{price:0}]){
    assert.equal(roundOffer({...data,itineraries:[{...row,...changes}]},plan),null);
  }
});
