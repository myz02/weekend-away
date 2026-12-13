import {places, tongchengInternationalUrl} from './dist/flight-links.js';
import {internationalAirports} from './dist/destinations.js';
import {roundMoney} from './fees.mjs';
import {spaceRequestStarts} from './request-spacing.mjs';

const startSearch = spaceRequestStarts(1500);
const airport = /^[A-Z]{3}$/;
const time = /^([01]\d|2[0-3]):[0-5]\d$/;
const day = /^\d{4}-\d{2}-\d{2}$/;
let retryAt = 0;

function unwrap(payload, value) {
  return Array.isArray(value) && value[0] === 'ShallowReactive' ? payload[value[1]] : value;
}

export function parseTongchengInternational(html, {origin, destination, date, url, collectedAt}) {
  const serialized = html.match(/<script\b[^>]*\bid="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  const unavailable = () => Error('同程国际机票暂未返回可核对的航线和日期');
  if (!serialized) throw unavailable();
  const payload = JSON.parse(serialized);
  if (!Array.isArray(payload)) throw unavailable();
  const root = unwrap(payload, payload[0]);
  const response = unwrap(payload, payload[root?.data]);
  const list = unwrap(payload, payload[response?.['iflight-list']]);
  const rows = payload[list?.flights];
  if (payload[list?.departureCode] !== places[origin] || payload[list?.arrivalCode] !== places[destination] ||
      payload[list?.date] !== date || !Array.isArray(rows)) throw unavailable();

  // A valid page can contain an empty placeholder, even on routes with advertised fares.
  if (!rows.length) throw Object.assign(Error('同程未返回国际航班数据，无法确认是否有直飞班次'),
    {code:'INTERNATIONAL_EMPTY'});
  let direct = 0;
  const flights = rows.flatMap(index => {
    const fields = payload[index];
    if (!fields || typeof fields !== 'object') return [];
    const row = Object.fromEntries(Object.entries(fields).map(([key, ref]) => [key, payload[ref]]));
    if (row.transferCount === 0) direct++;
    const {flightNo, airline, depAirport, arrAirport, departTime, arriveTime, departDate, arriveDate,
      ticketPrice:fare, tax, totalPrice:total} = row;
    const matchesAirport = (city, code, name) => airport.test(code ?? '') &&
      (internationalAirports[city]?.includes(code) ?? name === city);
    if (row.transferCount !== 0 || row.cabinName !== '经济舱' || departDate !== date ||
        !day.test(arriveDate ?? '') || arriveDate < date || !time.test(departTime) || !time.test(arriveTime) ||
        !/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(flightNo) ||
        !matchesAirport(origin, depAirport, row.depCityName) ||
        !matchesAirport(destination, arrAirport, row.arrCityName) ||
        !Number.isFinite(fare) || fare <= 0 || !Number.isFinite(tax) || tax < 0 ||
        total !== roundMoney(fare + tax)) return [];

    let booking = url;
    try {
      const detail = new URL(row.detailUrl, url);
      if (detail.origin === 'https://m.ly.com' && detail.pathname === '/tiflight/book15.html' &&
          detail.searchParams.get('fn') === flightNo) booking = detail.href;
    } catch {}
    return [{number:flightNo, airline, origin, destination, date,
      departureTime:departTime, arrivalTime:arriveTime, nextDay:arriveDate !== date,
      departureDateTime:`${departDate} ${departTime}:00`, arrivalDateTime:`${arriveDate} ${arriveTime}:00`,
      depAirportCode:depAirport, arrAirportCode:arrAirport,
      departureAirport:row.depAirportName, arrivalAirport:row.arrAirportName,
      platform:'同程旅行', international:true, direct:true, currency:'CNY', adults:1, cabin:'economy',
      fare, tax, total, estimated:false, url:booking, sourceUrl:url, collectedAt:collectedAt.toISOString()}];
  });
  if (!flights.length && (direct || !rows.every(i => Number.isInteger(payload[payload[i]?.transferCount]) &&
      payload[payload[i].transferCount] > 0))) {
    throw Object.assign(Error('同程航班数据不完整，无法核对直飞含税价'), {code:'INTERNATIONAL_INCOMPLETE'});
  }
  return flights;
}

export async function collectTongchengInternational(origin, destination, date) {
  const url = tongchengInternationalUrl(origin, destination, date);
  return startSearch(async () => {
    const limited = () => Object.assign(Error('同程国际机票查询受限，请稍后重试'), {code:'TONGCHENG_RATE_LIMIT'});
    if (retryAt > Date.now()) throw limited();
    try {
      const response = await fetch(url, {signal:AbortSignal.timeout(12000)});
      if ([403, 429].includes(response.status)) {
        retryAt = Date.now() + 60000;
        throw limited();
      }
      if (!response.ok || new URL(response.url).origin !== new URL(url).origin) throw Error('同程国际机票响应不可用');
      const collectedAt = new Date();
      const flights = parseTongchengInternational(await response.text(), {origin, destination, date, url, collectedAt});
      return {origin, destination, date, url, platform:'同程旅行', collectedAt:collectedAt.toISOString(), flights};
    } catch (error) {
      if (error.code === 'TONGCHENG_RATE_LIMIT' || error.code?.startsWith('INTERNATIONAL_')) throw error;
      throw Error('同程国际机票暂未返回可核对的报价', {cause:error});
    }
  });
}
