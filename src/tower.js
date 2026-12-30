export const TIME_ZONE = 'Asia/Kolkata';
export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const format = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function kolkataParts(now = new Date()) {
  const values = {};
  for (const { type, value } of format.formatToParts(now)) {
    if (type !== 'literal') values[type] = Number(value);
  }
  return values;
}

/** India has no DST; constructing the next local-midnight UTC instant is explicit and testable. */
export function nextMidnight(now = new Date()) {
  const { year, month, day } = kolkataParts(now);
  const localDay = Date.UTC(year, month - 1, day);
  return new Date(localDay + 86400000 - IST_OFFSET_MS);
}

export function secondsUntilMidnight(now = new Date()) {
  const delta = nextMidnight(now).getTime() - now.getTime();
  return Math.max(0, Math.ceil(delta / 1000));
}

export function countdownState(now = new Date()) {
  const { year, month, day } = kolkataParts(now);
  const isNewYear = month === 1 && day === 1;
  const target = Date.UTC(isNewYear ? year : year + 1, 0, 1) - IST_OFFSET_MS;
  const seconds = Math.max(0, Math.ceil((target - now.getTime()) / 1000));
  return {
    seconds,
    days: Math.floor(seconds / 86400),
    isNewYear,
    isJustMidnight: isNewYear && now.getTime() - target <= 60000,
    // The final minute of 31 December, not every evening's midnight.
    isCountingDown: !isNewYear && seconds > 0 && seconds <= 60 && target - now.getTime() <= 60000,
  };
}

/**
 * Night-fall curve across the New Delhi day: [local hour, night factor 0..1].
 * Bright afternoon → golden hour → night falls through the evening → deep
 * night around midnight → dawn. Shared with the clock so the island follows
 * the real time of day.
 */
export const NIGHTFALL_KEYS = Object.freeze([
  Object.freeze([0, 0.95]),
  Object.freeze([2.5, 0.93]),
  Object.freeze([4.75, 0.88]),
  Object.freeze([6.25, 0.6]),
  Object.freeze([7.75, 0.36]),
  Object.freeze([12, 0.3]),
  Object.freeze([15.5, 0.36]),
  Object.freeze([17, 0.46]),
  Object.freeze([18.5, 0.58]),
  Object.freeze([19.75, 0.7]),
  Object.freeze([21, 0.84]),
  Object.freeze([22.5, 0.9]),
  Object.freeze([24, 0.95]),
]);

export const NIGHTFALL_PHASES = Object.freeze(['day', 'dawn', 'night', 'night-falls']);

export function nightfallPhase(hour) {
  if (hour >= 6.25 && hour < 16.5) return 'day';
  if (hour >= 16.5 && hour < 19.75) return 'night-falls';
  if (hour >= 19.75 || hour < 4.75) return 'night';
  return 'dawn';
}

/**
 * Compute the target night factor for an instant using New Delhi local time.
 * Smooth piecewise interpolation between NIGHTFALL_KEYS so the transition from
 * dusk to deep night happens gradually instead of stepping.
 */
export function nightfallTarget(now = new Date()) {
  const { hour, minute, second } = kolkataParts(now);
  const t = hour + (minute || 0) / 60 + (second || 0) / 3600;
  let night = NIGHTFALL_KEYS[NIGHTFALL_KEYS.length - 1][1];
  for (let i = 0; i < NIGHTFALL_KEYS.length - 1; i += 1) {
    const [h0, n0] = NIGHTFALL_KEYS[i];
    const [h1, n1] = NIGHTFALL_KEYS[i + 1];
    if (t >= h0 && t <= h1) {
      const span = Math.max(1e-6, h1 - h0);
      const k = (t - h0) / span;
      const eased = k * k * (3 - 2 * k);
      night = n0 + (n1 - n0) * eased;
      break;
    }
  }
  return { hour: +t.toFixed(3), night: +night.toFixed(3), phase: nightfallPhase(t) };
}

/** `?nightfall=<0..1>` pins the night factor for A/B screenshots/tests. */
export function requestedNightfallOverride(search = typeof location !== 'undefined' ? location.search : '') {
  try {
    const raw = new URLSearchParams(search).get('nightfall');
    if (raw === null) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
  } catch {
    return null;
  }
}

/** Draw using the present instant, never accumulated animation mixer's floating-point seconds. */
export function clockAngles(now = new Date()) {
  const { hour, minute, second } = kolkataParts(now);
  const minutes = minute + second / 60;
  return {
    hours: -(hour % 12 + minutes / 60) / 12 * Math.PI * 2,
    minutes: -minutes / 60 * Math.PI * 2,
  };
}

export class MidnightClock {
  constructor(faces, { now = () => new Date(), onMidnight = () => {}, onResync = () => {} } = {}) {
    this.faces=faces;this.now=now;this.onMidnight=onMidnight;this.onResync=onResync;
    this.preview=false;this.previewElapsed=0;this.previewDuration=7;this.fired=false;this.resyncElapsed=0;
    this.visListener=()=>{if(!document.hidden){this.lastNow=null;this.onResync();}};
    document.addEventListener('visibilitychange',this.visListener);
  }
  startPreview() { if(this.preview)return false;this.preview=true;this.previewElapsed=0;this.fired=false;return true; }
  stopPreview() { this.preview=false;this.fired=false; }
  draw() {
    const now=this.now();const angles=clockAngles(now);
    this.faces.forEach((face)=>{face.hour.rotation.z=angles.hours;face.minute.rotation.z=angles.minutes;});
    return {now,...countdownState(now)};
  }
  update(dt,{finaleSeen=false,finaleActive=false,enabled=true}={}) {
    if(this.preview){
      this.previewElapsed+=dt;
      if(this.previewElapsed>=this.previewDuration&&!this.fired){this.fired=true;this.onMidnight({preview:true});}
      return {seconds:Math.max(0,Math.ceil(this.previewDuration-this.previewElapsed)),isCountingDown:!this.fired,isPreview:true};
    }
    const state=this.draw();
    if(!finaleSeen&&!finaleActive&&enabled&&state.isNewYear&&!this.fired){this.fired=true;this.onMidnight({preview:false});}
    if(!state.isNewYear)this.fired=false;
    return state;
  }
  dispose(){document.removeEventListener('visibilitychange',this.visListener);}
}
