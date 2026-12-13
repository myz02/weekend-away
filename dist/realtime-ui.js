import {fliggyBookingLinks} from './flight-links.js';
import {budgetSettings,readModeBudgets} from './mode-budgets.js';
import {returnDate, weekend} from './engine.js';
import {plansWithinBudget} from './budget.js';
import {syncDepartureCalendar} from './departure-calendar.js';
import {destinations as cities} from './destinations.js';
import {internationalBookingUrl} from './flight-links.js';
import {cityGuides} from './city-guides.js';
import {guideRouteDetails} from './guide-route-details.js';
import {guideMapLink, localCostItems, weekendCost} from './trip-planning.js';
import {shortGuideStops} from './short-guide-stops.js';
import {fitGuideDay, returnBefore, weekendWindow, recommendedPlan} from './weekend-window.js';

document.documentElement.dataset.live = '1';

const $ = selector => document.querySelector(selector);
const money = amount => '¥' + amount.toLocaleString('zh-CN', {maximumFractionDigits: 2});
function initScenes() {
  const panoramas = ['guilin', 'huangshan', 'altay', 'lijiang', 'xiamen'];
  const scenes = cities.filter(city => city.hasPhoto && panoramas.includes(city.id));
  if (scenes.length < 2) {
    document.querySelectorAll('.scenes button').forEach(button => button.hidden = true);
    return;
  }
  let previous;
  try { previous = sessionStorage.getItem('weekend-hero'); } catch {}
  const choices = scenes.filter(city => city.id !== previous);
  let index = scenes.indexOf(choices[Math.floor(Math.random() * choices.length)]);
  function show(step) {
    index = (index + step + scenes.length) % scenes.length;
    const destination = scenes[index];
    const image = $('.hero-image');
    image.src = 'images/' + (destination.id === 'guilin' ? 'guilin-hero' : destination.id) + '.webp';
    image.alt = destination.city + ' · ' + destination.photoSubject;
    $('.hero-location').textContent = image.alt;
    try { sessionStorage.setItem('weekend-hero', destination.id); } catch {}
  }
  $('.scenes button:first-of-type').onclick = () => show(-1);
  $('.scenes button:last-of-type').onclick = () => show(1);
  show(0);
}
initScenes();

let job = null, tag = '全部', saved = false, busy = false, available = false;
let hasSearched = false;
let appliedBudget = null;
let coveredDates = [];
const destinationIds = new Set(cities.map(city => city.id));
let favorites = readFavorites();
function readFavorites() {
  try {
    const value = JSON.parse(localStorage.getItem('weekend-favorites'));
    return Array.isArray(value) ? value.filter(id => destinationIds.has(id)) : [];
  } catch { return []; }
}

function make(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

const noteText = $('.data-note');
const empty = $('#empty');
const otherCities = $('#unpriced-guides');
const budget = () => Number($('#budget').value);
const modeLabels = {flight: '飞机', rail: '高铁'};
const searchModes = () => {
  const mode = $('#travel-mode input:checked').value;
  return mode === 'compare' ? ['flight', 'rail'] : [mode];
};
const budgetKey = 'weekend-mode-budgets';
let storedBudgets;
try { storedBudgets = localStorage.getItem(budgetKey); } catch {}
const modeBudgets = readModeBudgets(storedBudgets);
const budgetMode = () => searchModes().length > 1 ? 'flight' : searchModes()[0];
function restoreBudget() {
  const mode = budgetMode();
  const {min,max,step} = budgetSettings[mode];
  Object.assign($('#budget'), {min,max,step,value:modeBudgets[mode]});
}
restoreBudget();
let refreshTrip;

function clock(minutes) {
  const inDay = ((minutes % 1440) + 1440) % 1440;
  return [Math.floor(inDay / 60), inDay % 60].map(n => String(n).padStart(2, '0')).join(':');
}

function weekendClock(minutes) {
  const day = ['周五', '周六', '周日', '周一'][Math.floor(minutes / 1440) + 1];
  return `${day ?? ''} ${clock(minutes)}`;
}

function playTime(minutes) {
  const rounded = Math.floor(minutes / 15) * 15;
  if (rounded === 0) return minutes ? '不到 15 分钟' : '0 分钟';
  const hours = Math.floor(rounded / 60);
  const remainder = rounded % 60;
  return [hours && `${hours} 小时`, remainder && `${remainder} 分钟`].filter(Boolean).join(' ');
}
const country = $('#country');
for (const name of new Set(cities.map(city => city.country).filter(Boolean))) {
  country.add(new Option(name, name));
}
country.onchange = () => {
  $('#city-search').value = '';
  if (!busy) {
    job = null;
    appliedBudget = null;
    noteText.textContent = '';
  }
  render();
};
const citiesWithCode = new Set(cities.flatMap(city => [city.airport, ...(city.airports ?? [])])
  .filter(Boolean).map(code => code.toLowerCase()));
function matchesCityKeyword(city) {
  const keyword = $('#city-search').value.trim().toLowerCase();
  if (city.regional && !saved && !keyword && !country.value) return false;
  if (country.value && city.country !== country.value) return false;
  if (/^[a-z]{3}$/.test(keyword) && citiesWithCode.has(keyword)) {
    return [city.airport, ...(city.airports ?? [])].includes(keyword.toUpperCase());
  }
  return [city.city, city.country, city.country === '印度尼西亚' ? '印尼' : '', city.alias, city.landmark, city.id.replace(/^asia-/, ''), city.airport, ...(city.airports ?? [])]
    .some(value => value?.toLowerCase().includes(keyword));
}
function matchesFilters(city) {
  return matchesCityKeyword(city) && (!saved || favorites.includes(city.id))
    && (tag === '全部' || (tag === '境外' && city.country) || city.tag === tag || (tag === '城市' && ['成都', '重庆', '昆明', '青岛', '厦门'].includes(city.city)));
}
function quoteFor(city, mode, sort = $('#sort').value) {
  const source = job?.sources[mode];
  const result = source?.results[city.city];
  const pending = source?.pending.has(city.city);
  const latest = job?.query.latest;
  const limit = appliedBudget ?? Infinity;
  if (mode === 'rail' && city.country) {
    return {mode, plans: [], text: '该目的地仅支持航班查询'};
  }
  if (mode === 'flight' && !city.airport) {
    return {mode, plans: [], text: '暂无直飞查询入口'};
  }
  if (pending && !result?.options?.length) return {mode, plans: [], text: '查询中…'};
  if (!result) return {mode, plans: [], text: '尚未查询', retry: !!appliedBudget};
  if (result.status === 'error') return {mode, result, plans: [], text: city.country && result.message ? result.message : '暂未拿到报价', retry: true};
  if (result.status === 'unavailable') return {mode, result, plans: [], text: result.message};
  if (result.status === 'no_match') return {mode, result, plans: [], text: city.country && result.message ? result.message : '没有合适班次'};
  if (result.status !== 'success') return {mode, result, plans: [], text: '暂未拿到报价', retry: true};

  const timely = (result.options ?? []).filter(plan => returnBefore(plan.inbound, latest));
  if (!timely.length) return {mode, result, plans: [], text: '没有合适班次'};
  const priced = plansWithinBudget({options: timely}, Infinity).sort((a, b) => a.total - b.total);
  if (!priced.length) {
    const reference = city.country && mode === 'flight' ? timely : [];
    return {mode, result, plans: [], reference, text: reference.length
      ? `往返票面 ${money(reference[0].fare)} · 税费待核实` : '总价待核实'};
  }
  const lowest = priced[0].total;
  if (lowest > limit) {
    return {mode, result, plans: [], reference:city.country ? priced : undefined,
      text: `最低 ${money(lowest)}，差 ${money(Math.round((lowest - limit) * 100) / 100)}`};
  }
  const plans = plansWithinBudget({options: priced}, limit);
  if (sort === 'recommended' && mode === 'flight' && plans.length) {
    const first = recommendedPlan(plans, mode);
    plans.splice(plans.indexOf(first), 1);
    plans.unshift(first);
  }
  if (sort === 'play' || (sort === 'recommended' && mode === 'rail')) {
    plans.sort((a, b) => (weekendWindow(b, mode)?.usableMinutes ?? -1) - (weekendWindow(a, mode)?.usableMinutes ?? -1)
      || a.total - b.total);
  }
  return {mode, result, plans};
}

function retryButton(city, quote) {
  const button = make('button', 'quote-retry', '补查');
  button.type = 'button';
  button.setAttribute('aria-label', `补查${city.city}${modeLabels[quote.mode]}`);
  button.onclick = () => void requestQuotes(job, quote.mode, [city.city]);
  return button;
}

function earlyFlight(flight) {
  if (!flight || flight.departureTime >= '08:00' || new Date(flight.date + 'T00:00:00Z').getUTCDay() !== 6) return '';
  return flight.departureTime < '06:00' ? '周六红眼航班' : '周六早班';
}

function createQuote(city, quote) {
  const {mode, plans, result, text} = quote;
  const quoteBox = make('div', 'transport-quote');
  quoteBox.append(make('strong', 'quote-mode', modeLabels[mode]));
  const plan = plans[0];
  if (!plan) {
    quoteBox.append(make('p', 'quote-caption', text));
    if (quote.retry) quoteBox.append(retryButton(city, quote));
    if (city.country && result?.status === 'error') {
      quoteBox.append(sourceLink({title:'同程核对去程', url:internationalBookingUrl(job.query.origin, city.city, job.query.outDate)}));
    }
    return quoteBox;
  }
  const label = mode === 'flight' && earlyFlight(plan.outbound);
  if (result.partial) quoteBox.append(make('small', 'quote-caption', '部分时段未取得报价'));
  if (label) quoteBox.append(make('small', 'early-flight', label + ' ' + plan.outbound.departureTime));
  const timing = weekendWindow(plan, mode);
  const stale = Date.now() - Date.parse(result.collectedAt) > 86400000;
  quoteBox.append(
    make('b', 'quote-price', money(plan.total)),
    make('small', 'quote-caption', (mode === 'rail' ? '二等座往返' : plan.fare === null ? '往返参考价' : plan.estimated ? '往返含费估算' : '往返含费')
      + (stale ? ' · 旧报价' : '')),
  );
  const lowest = Math.min(...plans.map(p=>p.total));
  if (lowest < plan.total) quoteBox.append(make('small','quote-caption','其他时段低至 ' + money(lowest)));
  if (timing) {
    quoteBox.append(make('small', 'quote-play', `可玩约 ${playTime(timing.usableMinutes)}`));
  }
  return quoteBox;
}

function createCard(city, quotes) {
  const card = make('article', 'card live-card');
  const art = make('div', 'art city-art');
  if (city.hasPhoto) {
    const image = make('img', 'city-image');
    image.src = 'images/' + city.id + '.webp';
    image.alt = city.city + ' · ' + city.photoSubject;
    image.loading = 'lazy';
    art.append(image);
  } else {
    art.classList.add('city-text-art');
    art.dataset.theme = city.tag;
    if (city.regional) {
      art.classList.add('airport-art');
      art.append(make('b', 'airport-code', city.airport));
    }
  }
  const favorited = favorites.includes(city.id);
  const favorite = make('button', 'save' + (favorited ? ' saved' : ''));
  favorite.append($('#favorites svg').cloneNode(true));
  favorite.type = 'button';
  favorite.setAttribute('aria-label', (favorited ? '取消收藏' : '收藏') + city.city);
  favorite.setAttribute('aria-pressed', String(favorited));
  favorite.onclick = () => {
    favorites = favorited ? favorites.filter(id => id !== city.id) : [...favorites, city.id];
    try { localStorage.setItem('weekend-favorites', JSON.stringify(favorites)); } catch {}
    window.dispatchEvent(new CustomEvent('live-favorites-changed', {detail: favorites}));
    render();
  };
  art.append(favorite);
  const body = make('div', 'card-body');
  const caption = make('div', 'city-caption');
  const landmark = make('span', 'art-tag', city.regional ? '查航班' : city.id.startsWith('asia-') ? city.landmark : city.photoSubject || city.landmark);
  landmark.prepend($('.scenes svg').cloneNode(true));
  caption.append(make('h3', '', city.city), landmark);
  if (city.country) landmark.append(' · ' + city.country);
  art.append(caption);
  card.classList.toggle('preview', !quotes.length);
  const guide = cityGuides[city.id];
  if (quotes.length) {
    const comparison = make('div', 'transport-quotes');
    comparison.append(...quotes.map(quote => createQuote(city, quote)));
    body.append(comparison);
  }
  if (city.regional || guide || quotes.some(quote => quote.plans.length)) {
    const label = quotes.length ? '看行程 ↗' : '↗';
    const button = make('button', 'detail', label);
    button.type = 'button';
    button.setAttribute('aria-label', `看行程：${city.city}`);
    if (city.regional && !quotes.length) {
      button.setAttribute('aria-label', '查询航班：' + city.city);
      button.onclick = () => {
        $('#city-search').value = city.airport;
        if (!busy) {
          if (searchModes()[0] === 'rail') $('#travel-mode input[value="flight"]').click();
          void loadFares(budget());
        }
      };
    } else button.onclick = () => showPlans(city);
    const actions = make('div', 'live-card-actions');
    actions.append(button);
    body.append(actions);
  }
  card.append(art, body);
  return card;
}

function updateBudget() {
  const slider = $('#budget');
  $('#budget-value').textContent = money(budget());
  slider.style.setProperty('--fill', (budget() - slider.min) / (slider.max - slider.min) * 100 + '%');
}

function render() {
  syncDepartureCalendar();
  const earliest = $('#earliest').value;
  const returnEarliest = $('#return-earliest').value;
  const latest = $('#return-latest').value;
  const fridayFlight = searchModes().includes('flight') && $('#departure-day').value === '5';
  $('#time-preferences-value').textContent = [earliest && (fridayFlight
    ? '飞机 ' + earliest + ' 至周六 08:00 前' : '去 ' + earliest + ' 后'),
    returnEarliest && `回 ${returnEarliest} 后`, latest && `${latest} 前抵达`].filter(Boolean).join(' · ');
  for (const [mode, source] of Object.entries(job?.sources ?? {})) {
    const expired = new Set();
    for (const [city, result] of Object.entries(source.results)) {
      const {temporaryExpiresAt, expiresAt, ...saved} = result;
      if (Date.parse(temporaryExpiresAt ?? expiresAt) <= Date.now()) {
        source.results[city] = {...saved, status:'error', options:[], message:'临时报价已到期，可重新补查。'};
        expired.add(city);
      }
    }
    if (expired.size) refreshTrip?.(mode, expired);
  }
  const origin = $('#origin').value;
  const sort = $('#sort').value;
  const modes = job?.modes ?? [];
  const matchingCities = cities.filter(city => (!job || city.city !== origin)
    && matchesFilters(city))
    .map(city => {
      const quotes = modes.filter(mode => mode !== 'rail' || !city.country || modes.length === 1)
        .map(mode => quoteFor(city, mode, sort));
      const priced = quotes.filter(quote => quote.plans.length);
      return {
        city, quotes, priced: priced.length > 0,
        total: Math.min(...priced.map(quote => quote.plans[0].total)),
        playable: Math.max(...priced.map(quote => weekendWindow(quote.plans[0], quote.mode)?.usableMinutes ?? -1)),
      };
    });
  const filtered = appliedBudget !== null;
  const entries = matchingCities.filter(entry => !filtered || entry.priced);
  const others = filtered ? matchingCities.filter(entry => !entry.priced) : [];
  if (sort === 'price') entries.sort((a, b) => a.total - b.total);
  if (sort === 'play' || sort === 'recommended') entries.sort((a, b) => b.playable - a.playable || a.total - b.total);
  updateBudget();
  $('#fav-count').textContent = favorites.length;
  $('#sort').hidden = !job;
  if (!busy) {
    $('.search-submit').textContent = '查往返报价';
  }
  $('#section-title').textContent = saved ? '收藏目的地' : filtered ? '预算内目的地' : '目的地';
  const date = $('#departure').value;
  const shortDate = value => value.slice(5).replace('-', '/');
  const dateRange = date ? shortDate(date) + '–' + shortDate(returnDate(date)) : '请选择出发日期';
  const progress = filtered ? `${entries.length} 个目的地有 ${money(appliedBudget)} 内的往返报价`
    : `${entries.length} 个目的地`;
  $('#result-summary').textContent = `${origin}出发 · ${dateRange} · ${progress}`;
  $('#cards').replaceChildren(...entries.map(({city, quotes}) => createCard(city, quotes)));
  otherCities.hidden = !others.length;
  otherCities.querySelector('summary').textContent = `查看其他 ${others.length} 个目的地的报价状态`;
  $('#unpriced-guide-cards').replaceChildren(...(otherCities.open ? others.map(({city, quotes}) => createCard(city, quotes)) : []));
  empty.hidden = entries.length > 0 || (busy && filtered);
  const unverified = filtered && matchingCities.length && matchingCities.every(entry =>
    entry.quotes.some(quote => quote.result?.status === 'error') &&
    !entry.quotes.some(quote => quote.result?.status === 'success'));
  empty.querySelector('h3').textContent = unverified ? '报价暂时无法核实' : filtered ? '目前没有预算内的往返报价' : '没有符合当前筛选的目的地';
  empty.querySelector('p').textContent = unverified ? '平台未提供完整报价，仍可能有航班。展开下方城市可补查或前往购票平台核对。' : filtered
    ? '展开下方目的地，可查看差多少预算、没有合适班次或暂未拿到报价。'
    : '试试更换搜索词或目的地分类。';
}

otherCities.ontoggle = render;

function flightBreakdown(direction, flight, mode, bundled) {
  const section = make('section', 'flight-breakdown');
  const label = direction === '去程' && mode === 'flight' && earlyFlight(flight);
  if (label) section.append(make('small', 'early-flight', label));
  section.append(
    make('p', '', `${direction} ${flight.date} · ${flight.number} · ${flight.departureTime} → ${flight.arrivalTime}${flight.nextDay ? '（次日）' : ''}`),
    make('p', 'muted', mode === 'rail' ? `${flight.departureAirport} → ${flight.arrivalAirport}`
      : `${flight.departureAirport}（${flight.depAirportCode}） → ${flight.arrivalAirport}（${flight.arrAirportCode}）`),
  );
  if (mode === 'rail') {
    section.append(make('p', 'fee-line', `二等座 ${money(flight.fare)} · ${flight.seats === '有' ? '有余票' : '余票 ' + flight.seats + ' 张'}`));
    return section;
  }
  if (bundled) return section;
  if (['Trip.com','Kiwi.com'].includes(flight.platform)) {
    section.append(make('p', 'fee-line', flight.platform + ' 单程报价 ' + money(flight.total) + '（税费未单列）'));
    return section;
  }
  const fees = flight.fees;
  if (fees) {
    section.append(make('p', 'fee-line', `票面 ${money(flight.fare)} ＋ 机建 ${money(fees.airport)} ＋ 燃油 ${money(fees.fuel)} ＝ 估算 ${money(flight.total)}`));
  } else if (Number.isFinite(flight.total) && Number.isFinite(flight.tax)) {
    section.append(make('p', 'fee-line', `票面 ${money(flight.fare)} ＋ 税费 ${money(flight.tax)} ＝ ${money(flight.total)}`));
  } else {
    section.append(make('p', 'muted', `票面 ${money(flight.fare)} · ${flight.rawFee || '税费待核实'}`));
  }
  return section;
}

function flightBooking(destination, {origin, outDate, backDate}) {
  const urls = fliggyBookingLinks(origin, destination, outDate, backDate, navigator);
  const link = make('a', 'detail round-trip-search', urls.app ? '飞猪网页版 ↗' : '去飞猪搜索往返 ↗');
  link.href = urls.web;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  if (!urls.app) return link;

  const actions = make('div', 'flight-booking-actions');
  const app = make('a', 'detail round-trip-search flight-app-link', '打开飞猪 App ↗');
  app.href = urls.app;
  actions.append(app, link);
  return actions;
}

function railBooking(url) {
  const link = make('a', 'detail round-trip-search', '去 12306 查往返 ↗');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function sourceLink({title, url}) {
  const link = make('a', '', title + ' ↗');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function renderWeekendCost(selection, values) {
  const panel = make('details', 'guide-notes trip-cost');
  panel.append(make('summary', '', '周末花费参考'));
  const breakdown = make('div', 'trip-cost-breakdown');
  const total = make('output', 'trip-cost-total');
  total.setAttribute('aria-live', 'polite');
  const quote = selection?.plan.total;
  const knownFare = Number.isFinite(quote);
  const fare = make('p', 'trip-cost-fare');
  if (knownFare) {
    fare.append(make('span', '', `${modeLabels[selection.mode]}往返报价`), make('strong', '', money(quote)));
  } else fare.textContent = '往返交通待查询';
  panel.append(fare, make('p', 'muted trip-cost-note', '成人 1 人。以下是可修改的预留金额，住宿按一晚填写。'), breakdown, total);

  function renderTotal() {
    const sums = weekendCost(values, quote);
    if (!sums) {
      total.textContent = '请填写各项金额，填 0 可跳过该项。';
      return;
    }
    total.replaceChildren(
      make('span', '', knownFare ? '周末合计参考' : '本地花费小计'),
      make('strong', '', money(sums.total ?? sums.local)),
    );
  }

  for (const {id, label} of localCostItems) {
    const row = make('label', 'trip-cost-row');
    const input = make('input', '');
    input.type = 'number';
    input.inputMode = 'decimal';
    input.min = '0';
    input.max = '50000';
    input.step = '0.01';
    input.value = values[id];
    input.setAttribute('aria-label', label);
    input.oninput = () => {
      values[id] = input.value;
      renderTotal();
    };
    row.append(make('span', '', label), input);
    breakdown.append(row);
  }
  renderTotal();
  return panel;
}

function mapControl(title, map) {
  if (!map.choices?.length) {
    const link = sourceLink({title, url:map.url});
    link.setAttribute('aria-label', map.label);
    return link;
  }

  const menu = make('details', 'guide-map-menu');
  const summary = make('summary', '', title === '查看地图' ? title : `${title} · 地图`);
  summary.setAttribute('aria-label', map.label);
  const choices = make('div', 'guide-map-choices');
  for (const {title, url} of map.choices) {
    const link = make('a', '', `${title} ↗`);
    link.href = url;
    choices.append(link);
  }
  menu.append(summary, choices);
  return menu;
}

function renderGuideDays(route, city, days, timing) {
  const sections = days.map((day, index) => {
    const window = timing?.days[index];
    const itinerary = fitGuideDay(day, index, window, shortGuideStops[city.id]?.[index] ?? '住宿附近街区');
    const details = itinerary === day
      ? guideRouteDetails[city.id]?.[day.title]
      : {stay: ['30–60 分钟'], legs: []};
    const section = make('section', 'guide-day');
    section.append(make('h3', '', `Day ${index + 1} · ${itinerary.title}`));
    if (window?.usableMinutes > 0) {
      section.append(make('p', 'guide-hours', `预计游玩时段 ${clock(window.start)}–${clock(window.end)}`));
    }
    const stops = make('ol', 'guide-route');
    for (const [position, stop] of itinerary.stops.entries()) {
      const item = make('li', '');
      const visit = make('div', 'guide-stop');
      visit.append(make('strong', '', stop));
      const stay = details?.stay[position];
      if (stay) {
        const duration = make('small', 'guide-stay');
        duration.append(make('span', 'sr-only', '建议停留 '), stay);
        visit.append(duration);
      }
      item.append(visit);
      if (position < itinerary.stops.length - 1) {
        const leg = make('div', 'guide-leg');
        const arrow = make('span', '', '↓');
        arrow.setAttribute('aria-hidden', 'true');
        const distance = details?.legs[position] ?? '查看地图';
        const map = guideMapLink(city, stop, itinerary.stops[position + 1], distance, navigator);
        leg.append(arrow, mapControl(distance, map));
        item.append(leg);
      }
      stops.append(item);
    }
    if (stops.childElementCount) section.append(stops);
    section.append(make('p', 'muted guide-day-intro', itinerary.tip));
    return section;
  });
  route.replaceChildren(...sections);
}

function renderGuide(box, city, guide, selection, costValues) {
  const plan = selection?.plan;
  const timing = plan && weekendWindow(plan, selection.mode);
  const notes = make('details', 'guide-notes');
  notes.append(make('summary', '', '住宿与返程'));
  notes.append(make('p', 'muted', guide.notes ?? `住宿可选${guide.stay}。`),
    make('p', 'muted', guide.returnTip));
  if (guide.travelLink) notes.append(sourceLink(guide.travelLink));
  const estimate = make('p', 'guide-estimate');
  if (timing) {
    estimate.append(
      make('strong', '', `预计可玩 ${playTime(timing.usableMinutes)}`),
      make('span', '', `${weekendClock(timing.leaveForReturn)} 前出发返程`),
    );
    notes.append(
      make('p', 'muted', `去 ${plan.outbound.number} · 回 ${plan.inbound.number}。预计 ${weekendClock(timing.arrivalInTown)} 到市区。若最后一站在市区，建议 ${weekendClock(timing.lastStopEnd)} 前结束游玩，取行李后于 ${clock(timing.leaveForReturn)} 前出发去${plan.inbound.departureAirport}。`),
      make('p', 'muted', `到达后预留出站和接驳约 ${timing.exitBuffer + timing.arrivalTransfer} 分钟。返程预留取行李 ${timing.luggageBuffer} 分钟、接驳约 ${timing.returnTransfer} 分钟，并建议提前 ${timing.departureBuffer} 分钟到场。游玩窗口按周六、周日 09:00–21:00 估算。若最后一站在远郊景区或岛上，请另留回城或离岛时间。`),
    );
  }
  const versions = make('div', 'city-detail-options guide-options');
  versions.setAttribute('role', 'group');
  versions.setAttribute('aria-label', '攻略版本');
  const relaxed = make('button', '', '休闲版');
  const compact = make('button', '', '特种兵版');
  const route = make('div', '');
  route.id = 'guide-days';
  route.setAttribute('aria-live', 'polite');
  const selectVersion = isCompact => {
    relaxed.setAttribute('aria-pressed', String(!isCompact));
    compact.setAttribute('aria-pressed', String(isCompact));
    renderGuideDays(route, city, isCompact ? guide.compactDays : guide.days, timing);
  };
  for (const button of [relaxed, compact]) {
    button.type = 'button';
    button.setAttribute('aria-controls', route.id);
  }
  relaxed.onclick = () => selectVersion(false);
  compact.onclick = () => selectVersion(true);
  versions.append(relaxed, compact);
  selectVersion(false);
  box.append(versions);
  if (timing) box.append(estimate);
  box.append(route, renderWeekendCost(selection, costValues), notes);
}

function showPlans(city) {
  const guide = cityGuides[city.id];
  const allModes = job?.modes ?? searchModes();
  const modes = city.country && allModes.includes('flight') ? ['flight'] : allModes;
  const quotes = modes.map(mode => quoteFor(city, mode));
  const priced = quotes.filter(quote => quote.plans.length);
  const first = priced.reduce((best, candidate) => {
    const price = candidate.plans[0].total - best.plans[0].total;
    if ($('#sort').value !== 'play') return price < 0 ? candidate : best;
    const duration = quote => weekendWindow(quote.plans[0], quote.mode)?.usableMinutes ?? -1;
    return duration(candidate) > duration(best) || (duration(candidate) === duration(best) && price < 0) ? candidate : best;
  }, priced[0]);
  const dialog = $('#trip-dialog');
  const box = $('#trip-content');
  const title = make('h2', '', city.city);
  title.id = 'trip-title';
  const heading = $('#trip-heading');
  heading.replaceChildren(title);
  dialog.setAttribute('aria-labelledby', title.id);

  let activeMode = first?.mode ?? modes[0];
  const initialPlan = first?.plans[0] ?? quotes.find(quote => quote.mode === activeMode)?.reference?.[0];
  let selection = initialPlan && {mode:activeMode, plan:initialPlan};
  const costValues = Object.fromEntries(localCostItems.map(({id, amount}) => [id, String(amount)]));
  let showingGuide;
  const tabs = make('div', 'city-detail-options transport-tabs');
  tabs.setAttribute('role', 'group');
  tabs.setAttribute('aria-label', '选择交通方案');
  const details = make('div', '');
  details.id = 'transport-options';

  function renderMode() {
    for (const button of tabs.children) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === activeMode));
    }
    details.replaceChildren();
    const quote = quoteFor(city, activeMode);
    const {result} = quote;
    const plans = quote.plans.length ? quote.plans : (quote.reference ?? []);
    const rail = activeMode === 'rail';
    if (!plans.length) {
      details.append(make('p', 'muted', quote.text));
      if (result?.message && result.message !== quote.text) details.append(make('p', 'muted', result.message));
      if (quote.retry && job) details.append(retryButton(city, quote));
      if (result?.searchUrl) details.append(railBooking(result.searchUrl));
      else if (result && !rail) {
        const {origin, outDate, backDate} = job.query;
        const params = new URLSearchParams({origin, destination: city.city, outDate, backDate});
        details.append(sourceLink({title: '去飞猪查往返', url: '/api/round-trip?' + params}));
        if (city.country) {
          const nextDay = new Date(outDate + 'T00:00:00Z');
          if (nextDay.getUTCDay() === 5) {
            nextDay.setUTCDate(nextDay.getUTCDate() + 1);
            const saturday = nextDay.toISOString().slice(0,10);
            details.append(sourceLink({title:'同程查周六早班', url:internationalBookingUrl(origin, city.city, saturday)}));
          }
          details.append(
            sourceLink({title:'同程查去程', url:internationalBookingUrl(origin, city.city, outDate)}),
            sourceLink({title:'同程查返程', url:internationalBookingUrl(city.city, origin, backDate)}),
          );
        }
      }
      return;
    }
    if (result?.partial) details.append(make('p', 'muted', '部分时段未取得报价，已保留其他班次。'));
    if (quote.text) details.append(make('p', 'muted', quote.text));
    details.append(make('p', 'muted', rail
      ? '铁路 12306 · 二等座，余票及成交价以购票页为准。'
      : city.country ? '当地时间 · 未标注整单的方案需分别购票。行李、税费和成交价以平台为准。'
        : '含机建燃油估算，成交价以购票页为准。'));
    for (const [index, plan] of plans.entries()) {
      const row = make('div', 'trip-summary');
      const price = Number.isFinite(plan.total)
        ? `${plan.fare === null ? '往返参考价' : plan.estimated ? '往返估算' : '往返总价'} ${money(plan.total)}`
        : `往返票面 ${money(plan.fare)} · 税费待核实`;
      row.append(
        make('b', '', `方案 ${index + 1} · ${price}${plan.returnUrl ? ' · Kiwi.com 往返整单' : plan.outbound.platform ? ' · ' + [...new Set([plan.outbound.platform, plan.inbound.platform])].filter(Boolean).join(' + ') : ''}`),
        flightBreakdown('去程', plan.outbound, activeMode, plan.returnUrl), flightBreakdown('返程', plan.inbound, activeMode, plan.returnUrl),
      );
      if (guide && weekendWindow(plan, activeMode)) {
        const view = make('button', 'detail guide-plan-button', '用这组班次看攻略');
        view.type = 'button';
        view.onclick = () => {
          selection = {mode: activeMode, plan};
          selectGuide(true);
          play.focus();
        };
        row.append(view);
      }
      if (plan.returnUrl) {
        row.append(make('p','muted','比同班次分开购买省 ' + money(plan.splitTotal - plan.total)),
          sourceLink({title:'Kiwi.com 查看往返',url:plan.returnUrl}));
      } else if (rail) {
        row.append(railBooking(result.searchUrl || 'https://www.12306.cn/'));
      } else if (['同程旅行','Trip.com','Kiwi.com'].includes(plan.outbound.platform)) {
        row.append(
          sourceLink({title:plan.outbound.platform + ' 查看去程', url:plan.outbound.url}),
          sourceLink({title:plan.inbound.platform + ' 查看返程', url:plan.inbound.url}),
        );
      } else row.append(flightBooking(city.city, {...job.query, outDate:plan.outbound.date}));
      details.append(row);
    }
    if (result.collectedAt) details.append(make('p', 'muted', '采集时间 ' + fareTime(result.collectedAt)));
  }

  for (const mode of modes) {
    const button = make('button', '', modeLabels[mode]);
    button.type = 'button';
    button.dataset.mode = mode;
    button.setAttribute('aria-controls', details.id);
    button.onclick = () => {
      activeMode = mode;
      const plan = quoteFor(city, mode).plans[0];
      selection = plan && {mode, plan};
      renderMode();
    };
    tabs.append(button);
  }
  const nav = make('div', 'city-detail-options');
  nav.setAttribute('role', 'group');
  nav.setAttribute('aria-label', '城市详情');
  const transport = make('button', '', '交通');
  const play = make('button', '', '游玩');
  for (const button of [transport, play]) {
    button.type = 'button';
    button.setAttribute('aria-controls', box.id);
  }
  function selectGuide(showGuide) {
    showingGuide = showGuide;
    transport.setAttribute('aria-pressed', String(!showGuide));
    play.setAttribute('aria-pressed', String(showGuide));
    box.replaceChildren();
    if (showGuide) renderGuide(box, city, guide, selection, costValues);
    else {
      if (modes.length > 1) box.append(tabs);
      box.append(details);
      renderMode();
    }
    box.scrollTop = 0;
  }
  refreshTrip = (mode, expired) => {
    if (!dialog.open) return;
    if (showingGuide && selection?.mode === mode && expired?.has(city.city)) {
      selection = null;
      selectGuide(true);
    } else if (!showingGuide && mode === activeMode && (!expired || expired.has(city.city))) {
      renderMode();
    }
  };
  transport.onclick = () => selectGuide(false);
  play.onclick = () => selectGuide(true);
  if (guide) {
    nav.append(transport, play);
    heading.append(nav);
  }
  selectGuide(!!guide && !initialPlan && !(city.country && job?.sources.flight?.results[city.city]));
  dialog.showModal();
}

function lock(value) {
  busy = value;
  country.disabled = value;
  $('#departure-trigger').disabled = value;
  $('#travel-mode').disabled = value;
  for (const id of ['origin', 'departure', 'departure-day', 'earliest', 'return-earliest', 'return-latest']) $('#' + id).disabled = value;
  $('.search-submit').classList.toggle('search-running', value);
  $('.search-submit').textContent = value ? '停止查询'
    : $('#city-search').value.trim() ? '查询匹配目的地 ↗' : '查询全部目的地 ↗';
}

function fareTime(value) {
  return new Date(value).toLocaleString('zh-CN', {timeZone: 'Asia/Shanghai', hour12: false,
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'});
}

async function requestQuotes(search, mode, destinations, cacheOnly = false) {
  if (!search || job !== search || !destinations.length) return;
  const source = search.sources[mode];
  const requested = destinations.filter(city => !source.pending.has(city));
  if (!requested.length) return;
  for (const city of requested) source.pending.add(city);
  render();
  refreshTrip?.(mode);
  const streaming = !cacheOnly && typeof TextDecoderStream !== 'undefined';
  const controller = new AbortController();
  search.controllers.add(controller);
  function accept(results, cached) {
    for (const [city, item] of Object.entries(results)) {
      if (!source.pending.has(city)) continue;
      source.results[city] = item;
      if (!cached || !item.partial) source.pending.delete(city);
    }
    if (job !== search) return;
    if (busy) {
      const remaining = Object.values(search.sources).reduce((n, s) => n + s.pending.size, 0);
      noteText.textContent = `已查 ${search.total - remaining}/${search.total} 条线路，报价陆续更新中…`;
    }
    if (!search.frame) {
      search.frame = requestAnimationFrame(() => {
        search.frame = null;
        if (job === search) render();
      });
    }
    refreshTrip?.(mode, new Set(Object.keys(results)));
  }
  try {
    const query = {...search.query, mode, cacheOnly, destinations: requested};
    const response = await fetch('/api/search', {
      method: 'POST', signal: controller.signal, body: JSON.stringify(query),
      headers: {'Content-Type': 'application/json', Accept: streaming ? 'application/x-ndjson' : 'application/json'},
    });
    if (response.ok && response.headers.get('content-type')?.includes('application/x-ndjson')) {
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      while (true) {
        const {value, done} = await reader.read();
        if (done) break;
        const lines = (buffer + value).split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          const part = JSON.parse(line);
          if (part.error) throw Error(part.error);
          accept(part.results, part.cached);
        }
      }
      if (requested.some(city => source.pending.has(city))) throw Error('查询中断');
      if (job === search && mode === 'flight' && requested.some(city => source.results[city]?.status === 'success')) {
        try { localStorage.setItem('weekend-last-cache', JSON.stringify({status:'complete', query:search.query})); } catch {}
      }
      return;
    }
    const data = await response.json();
    if (!response.ok) {
      for (const city of requested) {
        source.results[city] = data.code === 'RAIL_NOT_ON_SALE'
          ? {status: 'unavailable', message: '铁路返程尚未开售'}
          : {status: 'error', message: data.error || '查询未能完成，请重试。'};
      }
      return;
    }
    for (const city of requested) {
      source.results[city] = data.results?.[city] ?? {status: 'error'};
    }
    if (job === search && mode === 'flight' && !cacheOnly && !data.temporaryExpiresAt &&
      Object.values(data.results ?? {}).some(result => result.status === 'success')) {
      try { localStorage.setItem('weekend-last-cache', JSON.stringify(data)); } catch {}
    }
  } catch {
    for (const city of requested) {
      if (source.pending.has(city) && !source.results[city]?.options?.length && !controller.signal.aborted) {
        source.results[city] = {status: 'error', message: '暂时无法连接查询服务，请稍后补查。'};
      }
    }
  } finally {
    search.controllers.delete(controller);
    for (const city of requested) source.pending.delete(city);
    if (job === search) {
      render();
      refreshTrip?.(mode);
    }
  }
}

async function loadFares(limit) {
  if (busy) return;
  if (!available) {
    noteText.textContent = '票价查询服务未连接。请使用本机网页查询。';
    return;
  }
  const origin = $('#origin').value;
  const outDate = $('#departure').value;
  const earliest = $('#earliest').value;
  const returnEarliest = $('#return-earliest').value;
  const latest = $('#return-latest').value;
  if (!outDate || !earliest || !returnEarliest) {
    noteText.textContent = '请填写出发日期、去程和返程最早出发时间。';
    return;
  }
  if (latest && latest <= returnEarliest) {
    noteText.textContent = '周日最晚抵达时间需要晚于返程出发时间。';
    return;
  }
  const modes = searchModes();
  const queriedModes = limit === null ? modes.filter(mode => mode === 'flight') : modes;
  if (!queriedModes.length) return;
  const destinations = cities.filter(city => city.city !== origin && matchesFilters(city));
  const byMode = Object.fromEntries(queriedModes.map(mode =>
    [mode, destinations.filter(city => mode === 'rail' ? !city.country : city.airport).map(city => city.city)]));
  if (!Object.values(byMode).some(list => list.length)) {
    noteText.textContent = tag === '境外' && !modes.includes('flight')
      ? '境外目的地仅支持飞机，请切换交通方式。' : '当前搜索没有可查询的线路，请更换交通方式或搜索词。';
    return;
  }
  const query = {origin, outDate, backDate: returnDate(outDate), earliest, returnEarliest, ...(latest ? {latest} : {})};
  const sources = Object.fromEntries(modes.map(mode => [mode, {results: {}, pending: new Set()}]));
  const total = Object.values(byMode).reduce((n, list) => n + list.length, 0);
  const search = {query, modes, sources, total, controllers:new Set()};
  job = search;
  appliedBudget = limit;
  otherCities.open = destinations.length === 1;
  if ($('#trip-dialog').open) $('#trip-dialog').close();
  lock(true);
  noteText.textContent = limit === null ? '正在读取机票缓存…' : '正在查询往返报价，先返回的结果会先显示。';
  try {
    const overseas = new Set(destinations.filter(city => city.country).map(city => city.city));
    await Promise.all(queriedModes.flatMap(mode => {
      const requested = byMode[mode];
      const batches = mode === 'flight' && overseas.size
        ? [requested.filter(city => overseas.has(city)), requested.filter(city => !overseas.has(city))]
        : [requested];
      return batches.map(batch => requestQuotes(search, mode, batch, limit === null));
    }));
    hasSearched = true;
    const all = Object.values(sources).flatMap(source => Object.values(source.results));
    const errors = all.filter(item => item.status === 'error' || item.status === 'unavailable');
    const emptyInternational = errors.find(item => item.alternateCode?.startsWith('INTERNATIONAL_'));
    const limited = errors.find(item => item.code === 'FLYAI_RATE_LIMIT' || item.alternateCode === 'TONGCHENG_RATE_LIMIT');
    noteText.textContent = search.stopped ? '查询已停止，已返回的报价仍可查看。'
      : limit === null || !errors.length ? ''
      : errors.length + ' 条线路未取得报价。' + ((emptyInternational || limited || errors[0]).message || '请稍后补查。');
  } finally {
    lock(false);
    render();
  }
}

$('#search-form').onsubmit = event => {
  event.preventDefault();
  if (busy && job) {
    job.stopped = true;
    for (const controller of job.controllers) controller.abort();
    return;
  }
  void loadFares(budget());
};

for (const id of ['origin', 'departure', 'departure-day', 'earliest', 'return-earliest', 'return-latest']) {
  $('#' + id).addEventListener('change', () => {
    job = null;
    appliedBudget = null;
    if ($('#trip-dialog').open) $('#trip-dialog').close();
    render();
    if (hasSearched && $('#departure').value && searchModes().includes('flight')) void loadFares(null);
  });
}
$('#travel-mode').onchange = () => {
  restoreBudget();
  job = null;
  appliedBudget = null;
  if ($('#trip-dialog').open) $('#trip-dialog').close();
  noteText.textContent = '';
  render();
};

$('#budget').oninput = () => {
  modeBudgets[budgetMode()] = budget();
  try { localStorage.setItem(budgetKey, JSON.stringify(modeBudgets)); } catch {}
  updateBudget();
  if (appliedBudget !== null) {
    appliedBudget = budget();
    render();
  }
};
$('#sort').onchange = render;
$('#city-search').oninput = () => {
  if (!job && !busy) noteText.textContent = '';
  render();
};
$('#city-search').onkeydown = event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    $('#search-form').requestSubmit();
  }
};
$('#direct').checked = true;
$('#direct').disabled = true;
$('#chips').onclick = event => {
  const button = event.target.closest('[data-tag]');
  if (!button) return;
  tag = button.dataset.tag;
  country.value = '';
  $('#country-bar').hidden = tag !== '境外';
  if (tag === '境外' && !busy && !job?.modes.includes('flight')) {
    job = null;
    appliedBudget = null;
  }
  document.querySelectorAll('[data-tag]').forEach(item => item.classList.toggle('selected', item === button));
  render();
};
function setSaved(value) {
  saved = value;
  $('#discover').classList.toggle('active', !value);
  $('#favorites').classList.toggle('active', value);
  render();
}
$('#discover').onclick = () => setSaved(false);
$('#favorites').onclick = () => setSaved(true);
$('#reset').onclick = () => {
  tag = '全部';
  country.value = '';
  $('#country-bar').hidden = true;
  $('#budget').value = modeBudgets[budgetMode()] = budgetSettings[budgetMode()].initial;
  $('#city-search').value = '';
  if ($('#return-latest').value) {
    $('#return-latest').value = '';
    job = null;
  }
  appliedBudget = null;
  document.querySelectorAll('[data-tag]').forEach(item => item.classList.toggle('selected', item.dataset.tag === tag));
  setSaved(false);
};
$('#sort').value = 'recommended';
window.addEventListener('live-render', () => { favorites = readFavorites(); render(); });
lock(false);
render();

noteText.textContent = '正在连接票价缓存服务…';
try {
  const response = await fetch('/api/health', {cache: 'no-store'});
  const health = await response.json();
  available = health.mode === 'cache';
  if (available) {
    coveredDates = health.cache.dates;
    noteText.textContent = '';
  }
  else noteText.textContent = '票价缓存服务尚未就绪';
} catch {
  noteText.textContent = '当前网址未连接本机采集服务。请使用本机 http://127.0.0.1:4173/。';
}

try {
  const previous = JSON.parse(localStorage.getItem('weekend-last-cache'));
  if (previous?.status === 'complete' && previous.query?.returnEarliest &&
      previous.query.origin === $('#origin').value && coveredDates.includes(previous.query.outDate)) {
    const {query} = previous;
    const day = new Date(query.outDate + 'T12:00:00').getDay();
    $('#departure-day').value = String(day);
    $('#departure').min = weekend(new Date(), day);
    $('#departure').value = query.outDate;
    $('#earliest').value = query.earliest;
    $('#return-earliest').value = query.returnEarliest;
    $('#return-latest').value = query.latest ?? '';
    render();
  }
} catch {}
setInterval(render, 15000);
