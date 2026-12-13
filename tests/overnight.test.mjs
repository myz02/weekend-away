import test from 'node:test';
import assert from 'node:assert/strict';
import {runSearchBatch} from '../search-batch.mjs';

const friday = '2026-12-18', saturday = '2026-12-19', sunday = '2026-12-20';
async function lookup(outDate, earliest, fail) {
  const calls = [];
  const job = {query:{origin:'深圳', destinations:['成都'], outDate, backDate:sunday,
    earliest, returnEarliest:'18:00'}, results:{成都:{city:'成都'}}, completed:0};
  await runSearchBatch(job, {fetchLeg:async (from,to,date,filter) => {
    calls.push([date, filter.depHour]);
    if (date === fail) throw Error('超时');
    const back = date === sunday;
    const times = back ? ['17:59','18:00'] : date === friday ? ['20:59','21:00'] : ['00:00','07:59','08:00'];
    return {flights:times.map(departureTime => ({
      date, departureTime, arrivalTime:back ? '21:00' : '10:00', fare:100, total:120,
      depAirportCode:back?'CTU':'SZX', arrAirportCode:back?'SZX':'CTU',
    }))};
  }});
  return {result:job.results.成都,calls};
}
test('周五跨日包含零点和07:59，不含08:00，共用一次周日返程', async () => {
  const {result,calls}=await lookup(friday,'21:00');
  assert.deepEqual(calls,[[friday,21],[saturday,0],[sunday,18]]);
  assert.deepEqual(result.options.map(x=>x.outbound.departureTime),['21:00','00:00','07:59']);
  assert.ok(result.options.every(x=>x.inbound.departureTime==='18:00'));
});
test('单选周六仍按去程最早时间查询，无早八点上限', async () => {
  const {result}=await lookup(saturday,'07:00');
  assert.deepEqual(result.options.map(x=>x.outbound.departureTime),['07:59','08:00']);
});
test('一个日期查询失败保留另一日可用班次，并标记需要补查', async () => {
  for (const failed of [friday,saturday]) {
    const {result}=await lookup(friday,'21:00',failed);
    assert.equal(result.partial,true);
    assert.equal(result.status,'success');
    assert.ok(result.options.every(x=>x.outbound.date!==failed));
  }
});
