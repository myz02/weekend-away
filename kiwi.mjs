import {places} from './dist/flight-links.js';
import {internationalAirports} from './dist/destinations.js';
import {spaceRequestStarts} from './request-spacing.mjs';
import https from 'node:https';

import {lookup} from 'node:dns/promises';
import tls from 'node:tls';

// Some CDN addresses time out from mainland networks. Only retry the TLS handshake,
// never duplicate a search request or retry a rate-limited response.
const agent = new https.Agent({keepAlive:true, maxSockets:6, timeout:30000});
let preferred;
agent.createConnection = function(options, done) {
  const host = options.host;
  lookup(host, {all:true, family:4}).then(async addresses => {
    addresses.sort((a,b) => Number(b.address === preferred) - Number(a.address === preferred));
    for (const {address} of addresses.slice(0,4)) {
      const socket = await new Promise(resolve => {
        const connection = tls.connect({host:address, port:443, servername:host});
        const timer = setTimeout(() => connection.destroy(Error('TLS timeout')), 3200);
        function failed() { clearTimeout(timer); resolve(null); }
        connection.once('error', failed);
        connection.once('secureConnect', () => {
          clearTimeout(timer);
          connection.off('error', failed);
          resolve(connection);
        });
      });
      if (socket) {
        preferred = address;
        done(null, socket);
        return;
      }
    }
    done(Error('Kiwi unavailable'));
  }).catch(done);
};

const schedule = spaceRequestStarts(1200);
const hubs = {北京:['PEK','PKX'], 上海:['SHA','PVG'], 成都:['CTU','TFU']};
const matches = (city, code) => (internationalAirports[city] ?? hubs[city] ?? [places[city]]).includes(code);
const stamp = /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:\d\d$/;
let pausedUntil = 0;
const unavailable = () => Object.assign(Error('Kiwi.com 未返回可核实的直飞报价'), {code:'INTERNATIONAL_EMPTY'});

export function parseKiwi(data, origin, destination, date) {
  const collectedAt = new Date().toISOString();
  const pax = data?.passengers;
  if (data?.currency !== 'CNY' || pax?.adults !== 1 || pax.children !== 0 || pax.infants !== 0 ||
      !Array.isArray(data.itineraries)) throw unavailable();
  const flights = [];
  for (const trip of data.itineraries) {
    const leg = trip?.outbound;
    if (trip?.tripType !== 'oneway' || trip.inbound || leg?.stops !== 0 || leg.segments?.length !== 1 ||
        !Number.isFinite(trip.price) || trip.price <= 0) continue;
    const s = leg.segments[0];
    if (s?.cabinClass !== 'Economy' || !matches(origin,s.from) || !matches(destination,s.to) ||
        !stamp.test(s.departureTime) || !stamp.test(s.arrivalTime) ||
        s.departureTime.slice(0,10) !== date || s.arrivalTime.slice(0,10) < date ||
        !/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(s.flightNumber ?? '')) continue;
    let link;
    try { link = new URL(trip.bookingUrl); } catch { continue; }
    if (!['https://kiwi.com','https://www.kiwi.com'].includes(link.origin) || link.username || link.password) continue;
    flights.push({origin,destination,date,number:s.flightNumber,airline:s.carrierName,
      departureTime:s.departureTime.slice(11,16), arrivalTime:s.arrivalTime.slice(11,16),
      departureDateTime:s.departureTime.replace('T',' '), arrivalDateTime:s.arrivalTime.replace('T',' '),
      nextDay:s.arrivalTime.slice(0,10) !== date, depAirportCode:s.from, arrAirportCode:s.to,
      departureAirport:s.fromName || origin, arrivalAirport:s.toName || destination,
      platform:'Kiwi.com', international:true, direct:true, currency:'CNY', adults:1, cabin:'economy',
      fare:null, tax:null, total:trip.price, estimated:false, url:link.href, collectedAt});
  }
  if (!flights.length) throw unavailable();
  return {origin,destination,date,platform:'Kiwi.com',collectedAt,flights};
}

export function decodeKiwi(body) {
  const line = body.split(/\r?\n/).find(row => row.startsWith('data:'));
  const result = JSON.parse(line ? line.slice(5) : body).result;
  if (!result || result.isError) throw unavailable();
  return JSON.parse(result.content[0].text);
}

const limited = () => Object.assign(Error('Kiwi.com 查询限流，请稍后重试'), {code:'INTERNATIONAL_LIMIT'});
export function collectKiwi(origin, destination, date) {
    const args = {flyFrom:places[origin], flyTo:places[destination], departureDate:date.split('-').reverse().join('/'),
      currency:'CNY', cabinClass:'M', adults:1, max_sector_stopovers:0};
  return queryKiwi(args).then(data=>parseKiwi(data,origin,destination,date));
}

export function queryKiwi(args,timeout=24000) {
  if (Date.now() < pausedUntil) return Promise.reject(limited());
  return schedule(async () => {
    if (Date.now() < pausedUntil) throw limited();
    const body = JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'search-flight',arguments:args}});
    try {
      const response = await new Promise((resolve,reject) => {
        const req = https.request('https://mcp.kiwi.com', {agent,method:'POST',signal:AbortSignal.timeout(timeout),
          headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream',
            'Content-Length':Buffer.byteLength(body)}}, resolve);
        req.on('error',reject);
        req.end(body);
      });
      if (response.statusCode !== 200) {
        response.resume();
        if (response.statusCode === 429) {
          pausedUntil = Date.now() + Math.max(60, Number(response.headers['retry-after']) || 60)*1000;
          throw limited();
        }
        throw unavailable();
      }
      let raw = '';
      response.setEncoding('utf8');
      for await (const chunk of response) {
        raw += chunk;
        if (raw.length > 2000000) throw unavailable();
      }
      return decodeKiwi(raw);
    } catch (error) {
      if (error.code?.startsWith('INTERNATIONAL_')) throw error;
      throw Object.assign(Error('Kiwi.com 请求超时或响应异常'),{code:'INTERNATIONAL_UNAVAILABLE'});
    }
  });
}
