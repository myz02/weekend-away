import {collectTrip} from './trip.mjs';
import {collectKiwi} from './kiwi.mjs';
import {collectTongchengInternational} from './tongcheng-international.mjs';

export async function compareInternational(origin,destination,date,
    providers=[collectTrip,collectTongchengInternational,collectKiwi]) {
  const results=await Promise.allSettled(providers.map(provider=>provider(origin,destination,date)));
  const best=new Map();
  for (const result of results) {
    for (const f of result.value?.flights ?? []) {
      if (f.origin!==origin || f.destination!==destination || f.date!==date || !f.direct ||
          f.currency!=='CNY' || !Number.isFinite(f.total) || f.total<=0) continue;
      const key=[f.depAirportCode,f.arrAirportCode,f.number,f.departureTime,f.arrivalTime,f.nextDay].join('/');
      if (!best.has(key) || f.total<best.get(key).total) best.set(key,f);
    }
  }
  const flights=[...best.values()];
  if (!flights.length) {
    const failures=results.filter(r=>r.status==='rejected').map(r=>r.reason);
    if (!failures.length) return results[0].value;
    const code=failures.some(e=>e.code?.includes('LIMIT'))?'INTERNATIONAL_LIMIT':'INTERNATIONAL_EMPTY';
    throw Object.assign(Error(failures.map(e=>e.message).join('。')), {code});
  }
  return {origin,destination,date,flights,international:true,platform:'多平台比价',
    collectedAt:flights.map(f=>f.collectedAt).sort()[0]};
}
