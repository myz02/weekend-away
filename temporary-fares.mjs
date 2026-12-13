export function nextShanghaiNoon(now) {
  const day = now.toLocaleDateString('sv-SE', {timeZone: 'Asia/Shanghai'});
  const noon = new Date(day + 'T12:00:00+08:00');
  if (now >= noon) noon.setUTCDate(noon.getUTCDate() + 1);
  return noon.toISOString();
}

export function openTemporaryFares(store, fetchLeg, now, scope = 'temporary') {
  const pending = new Map();
  const legFor = (from, to, date, {depHour, arrHour}) =>
    ({mode:'flight', scope, from, to, date, depHour, arrHour});
  const readLeg = leg => store.getLeg(leg, now().toISOString());

  async function get(from, to, date, filter) {
    const leg = legFor(from, to, date, filter);
    const stored = readLeg(leg);
    if (stored) return stored;
    const key = JSON.stringify(leg);
    if (!pending.has(key)) {
      const request = (async () => {
        const result = await fetchLeg(from, to, date, filter);
        const expiresAt = result.international || result.platform === 'Kiwi.com'
          ? new Date((result.international ? Math.min(now().getTime(), Date.parse(result.collectedAt) || Infinity) : now().getTime()) + 15 * 60000).toISOString()
          : nextShanghaiNoon(now());
        const temporary = {...result, temporaryExpiresAt: expiresAt};
        store.saveLeg(leg, temporary, expiresAt);
        return temporary;
      })().finally(() => pending.delete(key));
      pending.set(key, request);
    }
    return pending.get(key);
  }

  return {get, read: (from, to, date, filter) => readLeg(legFor(from, to, date, filter)),
    sweep: () => store.sweepExpired(now().toISOString())};
}
