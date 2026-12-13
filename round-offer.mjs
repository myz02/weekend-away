import {queryKiwi} from './kiwi.mjs';
import {recommendedPlan} from './dist/weekend-window.js';

function matches(leg,f) {
  const s=leg?.segments?.[0];
  return leg?.stops===0 && leg.segments?.length===1 && s?.cabinClass==='Economy' &&
    s.flightNumber===f.number && s.from===f.depAirportCode && s.to===f.arrAirportCode &&
    s.departureTime===f.departureDateTime.replace(' ','T') &&
    s.arrivalTime===f.arrivalDateTime.replace(' ','T');
}

export function roundOffer(data,plan) {
  const p=data?.passengers;
  if (data?.currency!=='CNY' || p?.adults!==1 || p.children!==0 || p.infants!==0) return null;
  let best=null;
  for (const row of data.itineraries??[]) {
    if (row?.tripType!=='return' || !Number.isFinite(row.price) || row.price<=0 ||
        !matches(row.outbound,plan.outbound) || !matches(row.inbound,plan.inbound)) continue;
    let url;
    try { url=new URL(row.bookingUrl); } catch { continue; }
    if (!['https://kiwi.com','https://www.kiwi.com'].includes(url.origin) || url.username || url.password) continue;
    if (!best || row.price<best.total) best={total:row.price,url:url.href};
  }
  return best;
}

const cache=new Map();
const day=date=>date.split('-').reverse().join('/');
const hour=(f,delta=0)=>String(Math.min(23,Number(f.departureTime.slice(0,2))+delta)).padStart(2,'0')+':00';

export async function checkReturn(item,canFetch) {
  const plan=recommendedPlan(item.options,'flight');
  const {outbound:a,inbound:b}=plan;
  if (!a.international || ![a,b].every(f=>f.departureDateTime && f.arrivalDateTime)) return;
  const key=JSON.stringify([a.depAirportCode,a.arrAirportCode,a.number,b.number,a.departureDateTime,b.departureDateTime,a.arrivalDateTime,b.arrivalDateTime]);
  let entry=cache.get(key);
  if (!entry || entry.until<=Date.now()) {
    if (!canFetch) { item.partial=true; return; }
    const args={flyFrom:a.depAirportCode,flyTo:a.arrAirportCode,departureDate:day(a.date),returnDate:day(b.date),
      dtime_from:hour(a),ret_dtime_from:hour(b),currency:'CNY',adults:1,cabinClass:'M',max_sector_stopovers:0};
    if (hour(a)!=='23:00') args.dtime_to=hour(a,1);
    if (hour(b)!=='23:00') args.ret_dtime_to=hour(b,1);
    if (a.number.slice(0,2)===b.number.slice(0,2)) args.select_airlines=a.number.slice(0,2);
    entry={until:Date.now()+900000};
    entry.promise=queryKiwi(args,15000).then(data=>roundOffer(data,plan)).catch(()=>{
      entry.until=Date.now()+60000;
      return null;
    });
    if (cache.size>=500) cache.delete(cache.keys().next().value);
    cache.set(key,entry);
  }
  const offer=await entry.promise;
  if (!offer || offer.total>=plan.total || entry.until<=Date.now()) return;
  const bundled={...plan,total:offer.total,fare:null,estimated:false,returnUrl:offer.url,splitTotal:plan.total};
  item.options=item.options.map(p=>p===plan?bundled:p).sort((a,b)=>a.total-b.total);
  item.best=item.options[0];
  item.temporaryExpiresAt=[item.temporaryExpiresAt,new Date(entry.until).toISOString()].filter(Boolean).sort()[0];
}
