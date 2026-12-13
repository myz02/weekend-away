import net from 'node:net';
import {destinations, internationalAirports, originAirports} from './dist/destinations.js';
import {spaceRequestStarts} from './request-spacing.mjs';

// The default 250ms address switch can abandon every overseas IPv4 endpoint
// before TCP connects on a dual-stack host with no IPv6 route.
if (net.getDefaultAutoSelectFamilyAttemptTimeout()<1000) net.setDefaultAutoSelectFamilyAttemptTimeout(1000);

const airports = {...internationalAirports, 北京:['PEK','PKX'], 上海:['PVG','SHA'], 成都:['TFU','CTU']};
const codes = city => airports[city] ?? [originAirports[city]];
const offsets = {韩国:9,日本:9,东帝汶:9,马来西亚:8,新加坡:8,文莱:8,菲律宾:8,越南:7,泰国:7,柬埔寨:7,老挝:7,缅甸:6.5};
const zones = new Map();
for (const city of Object.keys(originAirports)) for (const code of codes(city)) zones.set(code,8);
for (const {country,city} of destinations) {
  if (offsets[country]) for (const code of codes(city)) zones.set(code,offsets[country]);
}
// Indonesia spans three time zones. Skip airports without a known local offset.
for (const [hours,list] of [[7,'CGK HLP SUB YIA JOG BDO KNO BTH SOC SRG'],[8,'DPS UPG LOP BPN MDC LBJ'],[9,'DJJ AMQ SOQ']]) {
  for (const code of list.split(' ')) zones.set(code,hours);
}
const local = (ms,code) => new Date(ms + zones.get(code)*3600000).toISOString().slice(0,19).replace('T',' ');
const originUrl = 'https://us.trip.com';

export function parseTrip(html, from, to, now = new Date()) {
  const flights = [];
  const today = new Date(now.getTime()+28800000).toISOString().slice(0,10);
  if (!zones.has(from) || !zones.has(to)) return flights;
  for (const script of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let graph;
    try { graph=JSON.parse(script[1])['@graph']; } catch { continue; }
    if (!Array.isArray(graph)) continue;
    const names = new Map(graph.filter(x=>x?.['@type']==='Airport').map(x=>[x.iataCode,x.name]));
    for (const row of graph) {
      if (row?.['@type'] !== 'Flight' || row.isNonstop !== true ||
          row.departureAirport?.['@id'] !== originUrl+'/flights/#airport/'+from ||
          row.arrivalAirport?.['@id'] !== originUrl+'/flights/#airport/'+to) continue;
      const {offers:o,flightNumber:number,departureTime:dep,arrivalTime:arr} = row;
      if (!/^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/.test(number ?? '') || o?.priceCurrency !== 'CNY' ||
          o.availability !== 'https://schema.org/InStock' || !Number.isFinite(o.price) || o.price<=0 ||
          !/^\d{4}-\d\d-\d\d$/.test(o.priceValidUntil) || o.priceValidUntil<today || o.validFrom>today ||
          !/Z$/.test(dep) || !/Z$/.test(arr) || !(Date.parse(arr)>Date.parse(dep))) continue;
      let url;
      try { url=new URL(o.url); } catch { continue; }
      const q=url.searchParams;
      // Trip's route pages may encode both local wall clocks with a fixed +08 offset.
      // Anchor the Chinese endpoint and check elapsed time before accepting either format.
      const duration=/^PT(?:(\d+)H)?(?:(\d+)M)?$/.exec(row.estimatedFlightDuration);
      if (!duration) continue;
      const ms=(Number(duration[1]||0)*60+Number(duration[2]||0))*60000;
      if (ms<=0 || ms>86400000) continue;
      const start=zones.get(from)===8 ? Date.parse(dep) : Date.parse(arr)-ms;
      const end=start+ms;
      const departureDateTime=local(start,from), arrivalDateTime=local(end,to);
      if ((start!==Date.parse(dep) || end!==Date.parse(arr)) &&
          (departureDateTime!==local(Date.parse(dep),'SZX') || arrivalDateTime!==local(Date.parse(arr),'SZX'))) continue;
      const date=departureDateTime.slice(0,10);
      if (url.origin!==originUrl || !url.pathname.startsWith('/flights/') || url.username || url.password ||
          q.get('flighttype')!=='s' || q.has('rdate') || q.get('ddate')!==date ||
          q.get('recentviewflt')?.toUpperCase()!==number || Number(q.get('recentviewprice'))!==o.price ||
          q.get('dairportcode')!==from || q.get('aairportcode')!==to) continue;
      q.set('curr','CNY');
      flights.push({date, number, airline:row.provider?.name, departureDateTime, arrivalDateTime,
        departureTime:departureDateTime.slice(11,16),arrivalTime:arrivalDateTime.slice(11,16),
        nextDay:arrivalDateTime.slice(0,10)!==date,depAirportCode:from,arrAirportCode:to,
        departureAirport:names.get(from)||from,arrivalAirport:names.get(to)||to,
        platform:'Trip.com',international:true,direct:true,currency:'CNY',adults:1,cabin:'economy',
        fare:null,tax:null,total:o.price,estimated:false,url:url.href,collectedAt:now.toISOString()});
    }
  }
  return flights;
}

const cache=new Map(), pending=new Map();
const start=spaceRequestStarts(650);
let pause=0;
const limited=()=>Object.assign(Error('Trip.com 查询受限'),{code:'INTERNATIONAL_LIMIT'});
function route(from,to) {
  const key=(from+'-'+to).toLowerCase();
  if (cache.get(key)?.until>Date.now()) return cache.get(key).flights;
  if (pending.has(key)) return pending.get(key);
  const task=start(async()=>{
    if (Date.now()<pause) throw limited();
    const response=await fetch(originUrl+'/flights/airport-'+key+'/?curr=CNY',{signal:AbortSignal.timeout(14000),redirect:'error'});
    if (!response.ok) {
      await response.body?.cancel();
      if ([403,429,432].includes(response.status)) { pause=Date.now()+60000; throw limited(); }
      throw Error('Trip.com 暂不可用');
    }
    const html=await response.text();
    if (!html.includes('application/ld+json')) throw Error('Trip.com 页面缺少航班数据');
    const flights=parseTrip(html,from,to);
    if (cache.size>=200) cache.delete(cache.keys().next().value);
    cache.set(key,{flights,until:Date.now()+300000});
    return flights;
  }).finally(()=>pending.delete(key));
  pending.set(key,task);
  return task;
}

export async function collectTrip(origin,destination,date) {
  const pages=await Promise.allSettled(codes(origin).filter(a=>zones.has(a)).flatMap(a=>
    codes(destination).filter(b=>zones.has(b)).map(b=>route(a,b))));
  const flights=pages.flatMap(p=>p.value??[]).filter(f=>f.date===date).map(f=>({...f,origin,destination}));
  if (!flights.length) {
    if (pages.some(p=>p.reason?.code==='INTERNATIONAL_LIMIT')) throw limited();
    throw Error(pages.some(p=>p.status==='rejected')?'Trip.com 部分页面查询失败':'Trip.com 未提供该日可核实的直飞报价');
  }
  return {flights};
}
