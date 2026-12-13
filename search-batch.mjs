import {internationalAirports} from './dist/destinations.js';
import {collect, combine} from './live.mjs';

export async function runSearchBatch(job, {fetchLeg = collect, fetchAlternateLeg, concurrency = 3, compareReturn, onResult, cancelled} = {}) {
  const query = job.query;
  const destinations = [...new Set(query.destinations)];
  const friday = new Date(query.outDate + 'T00:00:00Z');
  const windows = [{date:query.outDate, earliest:query.earliest}];
  if (friday.getUTCDay() === 5 && query.mode !== 'rail' &&
      new Date(friday.getTime() + 2 * 86400000).toISOString().slice(0, 10) === query.backDate) {
    windows.push({date:new Date(friday.getTime() + 86400000).toISOString().slice(0, 10),
      earliest:'00:00', before:'08:00'});
  }
  const returnFilter = {};
  if (query.returnEarliest) returnFilter.depHour = Number(query.returnEarliest.slice(0, 2));
  if (query.latest) returnFilter.arrHour = Math.min(23, Number(query.latest.slice(0, 2)) + 1);
  let next = 0;
  job.status = 'running';

  async function searchPair(fetch, city, {date, earliest, before}, returns) {
    const leg = await fetch(query.origin, city, date, {depHour:Number(earliest.slice(0, 2))});
    const overseas = !!internationalAirports[city];
    if (overseas && !leg.flights.length && fetch === fetchLeg) throw Error('飞猪未返回可核实的直飞去程');
    // Apply the cutoff before ranking, otherwise cheaper later flights can displace early ones.
    const outbound = before ? {...leg, flights:leg.flights.filter(f => f.departureTime < before)} : leg;
    if (cancelled?.()) throw Error('查询已停止');
    if ((before || fetch === fetchAlternateLeg) && !outbound.flights.some(f => f.departureTime >= earliest)) {
      return {status:'no_match', verifiedFlights:leg.flights.length > 0, message:leg.flights.length ? '已查到的直飞去程不在所选时间内' : '同程仅返回中转航班'};
    }
    if (!returns.has(fetch)) {
      returns.set(fetch, fetch(city, query.origin, query.backDate, returnFilter));
    }
    const inbound = await returns.get(fetch);
    if (overseas && !inbound.flights.length && fetch === fetchLeg) throw Error('飞猪未返回可核实的直飞返程');
    const result = combine(outbound, inbound, earliest, query.latest, query.returnEarliest);
    return {...result, outbound, inbound, verifiedFlights:leg.flights.length > 0 && inbound.flights.length > 0, status:result.best ? 'success' : 'no_match',
      message:result.best ? '航班报价已返回，费用与支付金额请在购票平台核对' : '已查到的班次中没有符合时间和机场条件的直飞往返组合'};
  }

  async function searchWindow(item, city, window, returns) {
    try {
      Object.assign(item, await searchPair(fetchLeg, city, window, returns));
    } catch (error) {
      Object.assign(item, {status:'error', message:error.message, code:error.code});
    }
    if (cancelled?.() || !fetchAlternateLeg || Number.isFinite(item.best?.total)) return;
    try {
      const alternate = await searchPair(fetchAlternateLeg, city, window, returns);
      if (Number.isFinite(alternate.best?.total)) {
        Object.assign(item, alternate);
        delete item.code;
        return;
      }
      if (alternate.status === 'no_match' && item.status !== 'success') {
        if (item.status === 'error' && internationalAirports[city] && !alternate.verifiedFlights) {
          item.message += '。' + alternate.message;
          return;
        }
        Object.assign(item, alternate);
        delete item.code;
        return;
      }
      if (item.status === 'no_match') return;
      if (item.status === 'error') item.message += '。同程未取得符合条件的往返报价。';
    } catch (error) {
      if (query.cacheOnly) {
        if (item.status === 'no_match') Object.assign(item, {status:'error', message:error.message});
        return;
      }
      if (item.status === 'no_match') item.status = 'error';
      if (item.status === 'error') {
        item.message += `。${error.message}。`;
        item.alternateCode = error.code;
      }
    }
    if (!query.cacheOnly) item.fallbackAttempted = true;
  }

  async function worker() {
    while (next < destinations.length && !cancelled?.()) {
      const city = destinations[next++];
      const item = job.results[city];
      item.status = 'running';
      try {
        const returns = new Map();
        if (windows.length === 1) {
          await searchWindow(item, city, windows[0], returns);
        } else {
          const parts = await Promise.all(windows.map(async window => {
            const part = {};
            await searchWindow(part, city, window, returns);
            return part;
          }));
          const options = parts.flatMap(part => part.options ?? [])
            .sort((a,b) => (a.total ?? Infinity) - (b.total ?? Infinity) || a.fare - b.fare);
          const failure = parts.find(part => part.status === 'error');
          if (!options.length) Object.assign(item, failure ?? parts[0]);
          else {
            const successful = parts.filter(part => part.options?.length);
            const legs = successful.flatMap(part => [part.outbound, part.inbound]);
            Object.assign(item, {status:'success', options, best:options[0],
              matchingCount:successful.reduce((n,part) => n + part.matchingCount, 0),
              collectedAt:legs.map(leg => leg.collectedAt).filter(Boolean).sort()[0],
              temporaryExpiresAt:legs.map(leg => leg.temporaryExpiresAt).filter(Boolean).sort()[0],
              partial:!!failure, message:failure?.message ?? successful[0].message});
          }
        }
        if (internationalAirports[city] && item.options?.length && !cancelled?.()) await compareReturn?.(item);
      } finally {
        item.collectedAt ??= new Date().toISOString();
        job.completed++;
        onResult?.(item);
      }
    }
  }

  try {
    await Promise.all(Array.from({length: Math.min(concurrency, destinations.length)}, worker));
  } finally {
    job.status = 'complete';
    job.finishedAt = new Date().toISOString();
  }
}
