import {formatPrice, zoneText} from './market.js';
import {defaultRules} from './scan-rules.mjs';

const price = value => Number.isFinite(value) ? formatPrice(value) : 'unavailable';
const rule = (id, label, state, detail, at) => ({id, label, state, detail, at});
const barCount = count => `${count} ${count === 1 ? 'candle' : 'candles'}`;
const criteria = [
  ['break', 'Closed break'],
  ['retest', 'Separate retest'],
  ['ema', '9 / 21 EMA'],
  ['vwap', 'Session VWAP'],
  ['timing', 'Confirmation window'],
  ['location', 'Quote and zone proximity'],
];

const missing = {
  'no-levels': 'A supply or demand zone from your saved levels is required.',
  'awaiting-session': 'Waiting for regular-session candles and a usable regular-session quote.',
  dated: 'The saved levels and quote are from different sessions.',
  stale: 'The source data is cached or old. Current checks are paused.',
  loading: 'Waiting for the setup scan to finish.',
  unavailable: 'Setup candles or the regular-session quote are unavailable.',
  insufficient: 'Some required regular-session candles are missing.',
};

export function explainSetup(result) {
  const profile=result?.rules||defaultRules;
  const enabled=([id])=>profile[id]!==false;
  const rules=criteria.filter(enabled);
  const {stage = 'loading', evidence, zone} = result || {};
  if (!zone || !evidence) {
    if (stage === 'waiting-break') {
      const summary = result.barCount === 0
        ? 'No regular-session candle has closed yet.'
        : 'No completed candle has closed through a full supply or demand zone.';
      return {summary, checks: [
        rule('break', 'Closed break', 'pending', summary),
        ...rules.slice(1).map(([id, label]) => rule(id, label, 'pending', 'Waiting for a qualifying break.')),
      ]};
    }
    const summary = result?.message || missing[stage] || missing.unavailable;
    const state = ['loading', 'awaiting-session', 'awaiting-candle'].includes(stage) ? 'pending' : 'unavailable';
    return {summary, checks: rules.map(([id, label]) => rule(id, label, state))};
  }

  const bull = result.direction === 'bullish';
  const side = bull ? 'above' : 'below', area = bull ? 'supply' : 'demand';
  const retested = Number.isFinite(result.confirmedAt);
  const expired = evidence.candleStage === 'expired';
  const complete = `A closed candle broke ${side} ${area} at ${price(result.breakClose)}.`;
  let summary = retested
    ? profile.confirm>1?`The break closed ${side} ${area}. The retest held for ${profile.confirm} closes.`:`The break closed ${side} ${area}, and a separate candle confirmed the retest.`
    : `The break closed ${side} ${area}. A separate retest hasn’t confirmed.`;
  if (stage === 'invalidated') summary += ' The latest quote crossed the far side of the zone.';
  else if (result.lostSide) summary += ' A later candle closed back at or inside the broken edge.';
  else if (expired) summary += retested ? ' The confirmation has aged out.' : ' The retest window has expired.';
  else if (stage === 'extended') summary += ' The latest quote is too far from the broken edge.';
  else if (stage === 'indicator-conflict') summary += ' EMA or VWAP alignment failed.';
  else if (stage === 'indicators-unavailable') summary += ' Some indicator evidence is unavailable.';
  if (stage !== 'invalidated' && retested && evidence.quoteOnBreakSide === false) summary += ' The latest quote has returned to the broken edge or into the zone.';

  const readings = result.indicators || {};
  function alignment(id, label, values, missingDetail, index) {
    const passed = result.checks?.[index]?.passed;
    let state = 'unavailable', detail = missingDetail;
    if (passed === false) {
      state = 'failed';
      detail = retested ? 'The retest candle, latest closed candle and quote need to agree.' : 'The latest candle or quote is out of alignment.';
    } else if (passed === true) {
      state = retested ? 'passed' : 'pending';
      detail = retested ? 'Aligned at confirmation and on the latest candle and quote.' : 'Aligned so far. Confirmation also needs a separate retest candle.';
    }
    return rule(id, label, state, `${detail} ${values}`);
  }

  const distance = Number.isFinite(result.distance) ? result.distance : null;
  const location = evidence.invalidated || evidence.quoteOnBreakSide === false || distance > profile.widths ? 'failed'
    : distance === null || evidence.quoteOnBreakSide === null ? 'unavailable' : 'passed';
  const locationDetail = evidence.invalidated ? `The quote crossed the far edge at ${price(result.invalidation)}.`
    : distance === null ? 'A usable quote is required.'
      : `Quote ${price(result.quote?.price)} is ${distance.toFixed(2)} zone widths from ${price(evidence.edge)}. Limit ${profile.widths} width${profile.widths===1?'':'s'} (${price(evidence.width*profile.widths)}); quote must remain ${side} the edge for confirmation.`;

  return {summary, checks: [
    rule('break', 'Closed break', 'passed', `${complete} Zone ${zoneText(zone)}.`, result.breakAt),
    rule('retest', 'Separate retest', retested ? 'passed' : expired || evidence.invalidated ? 'failed' : 'pending',
      profile.confirm>1 ? `After a separate touch, ${profile.confirm} consecutive closes are required ${side} ${price(evidence.edge)}.`
        : retested ? `A later candle touched the zone and closed ${side} the edge at ${price(result.confirmClose)}.`
        : `A later candle must touch ${zoneText(zone)} and close strictly ${side} ${price(evidence.edge)}.`, result.confirmedAt),
    profile.ema&&alignment('ema', '9 / 21 EMA', `Latest EMA 9 ${price(readings.ema9)} · EMA 21 ${price(readings.ema21)}.`, 'EMA evidence is incomplete.', 0),
    profile.vwap&&alignment('vwap', 'Session VWAP', `Latest VWAP ${price(readings.vwap)}.`, 'Session VWAP evidence is incomplete.', profile.ema?1:0),
    rule('timing', 'Confirmation window', expired ? 'failed' : retested ? 'passed' : 'pending', result.lostSide ? 'A later close lost the breakout side. A new break is required.' : retested
      ? `Confirmation was ${barCount(evidence.barsSinceConfirmation)} ago. It expires after ${barCount(profile.fresh)}.`
      : `${barCount(evidence.barsSinceBreak)} since the break. Retest window ${barCount(profile.window)}.`),
    rule('location', 'Quote and zone proximity', location, locationDetail),
  ].filter(Boolean)};
}
