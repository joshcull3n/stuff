import { useEffect, useState } from 'react';

/*
  Repeating todos come back at the start of the next "window".
  A repeat is { every, unit, start }: windows are `every` `unit`s long, counted from `start`
  (local midnight of the day the repeat was set). Completing a todo hides it until the window
  after the one it was completed in begins, so finishing a weekly todo on day 6 brings it back
  on day 8, and a todo that's never finished just stays on the list instead of piling up.
*/

export const REPEAT_UNITS = ['days', 'weeks', 'months'];

export function startOfDay(ms = Date.now()) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// start of window number `n` (window 0 begins at repeat.start). uses calendar maths so
// daylight-saving changes don't drift it, and clamps month-ends (a repeat set on the 31st
// lands on the 30th/28th in shorter months).
function windowStart(repeat, n) {
  const start = new Date(repeat.start);
  const steps = n * repeat.every;
  if (repeat.unit === 'months') {
    const day = start.getDate();
    const d = new Date(start.getFullYear(), start.getMonth() + steps, 1);
    const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, daysInMonth));
    return d.getTime();
  }
  const d = new Date(start);
  d.setDate(d.getDate() + steps * (repeat.unit === 'weeks' ? 7 : 1));
  return d.getTime();
}

// when a repeating todo completed at `completedAt` should come back
export function nextReappearDate(repeat, completedAt = Date.now()) {
  if (completedAt < repeat.start)
    return windowStart(repeat, 1);
  // estimate which window we're in, then correct for month lengths / DST
  const approxDays = { days: 1, weeks: 7, months: 30.44 }[repeat.unit] * repeat.every;
  let n = Math.max(0, Math.floor((completedAt - repeat.start) / (approxDays * 86400000)));
  while (n > 0 && windowStart(repeat, n) > completedAt)
    n--;
  while (windowStart(repeat, n + 1) <= completedAt)
    n++;
  return windowStart(repeat, n + 1);
}

export function newRepeat(every, unit) {
  return { every, unit, start: startOfDay() };
}

export function describeRepeat(repeat) {
  if (!repeat)
    return '';
  const singular = repeat.unit.slice(0, -1);
  if (repeat.every === 1)
    return { days: 'daily', weeks: 'weekly', months: 'monthly' }[repeat.unit];
  return `every ${repeat.every} ${repeat.every === 1 ? singular : repeat.unit}`;
}

export function formatDay(ms) {
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: sameYear ? undefined : 'numeric' }).toLowerCase();
}

export function formatDayTime(ms) {
  const time = new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  return `${formatDay(ms)}, ${time}`;
}

const PRESETS = [
  { label: 'daily', unit: 'days' },
  { label: 'weekly', unit: 'weeks' },
  { label: 'monthly', unit: 'months' },
];

// inline row for choosing how often a todo repeats; shown in place of the options/actions row.
// daily / weekly / monthly pick the unit and the number sets how many (weekly + 2 = every 2 weeks).
// onSave gets { every, unit }, or null to stop repeating.
export const RepeatPicker = ({ value, onSave, onCancel }) => {
  const [every, setEvery] = useState(value?.every || 1);
  const [unit, setUnit] = useState(value?.unit || 'weeks');

  useEffect(() => {
    const handleKey = (e) => { if (e.key === 'Escape') onCancel(); };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onCancel]);

  const everyNumber = Math.min(365, Math.max(1, parseInt(every, 10) || 1));
  const save = () => onSave({ every: everyNumber, unit });

  return (
    <div className="repeatPicker fadeIn" data-todo-editor>
      {PRESETS.map((p) => (
        <span
          key={p.label}
          className={`todoAction${unit === p.unit ? ' selected' : ''}`}
          onClick={() => setUnit(p.unit)}
        >
          {p.label}
        </span>
      ))}
      <span className="repeatCustom">
        every
        <input
          type="number"
          min="1"
          max="365"
          value={every}
          onChange={(e) => setEvery(e.target.value)}
          onBlur={() => setEvery(everyNumber)}
          onKeyDown={(e) => { if (e.key === 'Enter') save(); }}
        />
        {everyNumber === 1 ? unit.slice(0, -1) : unit}
      </span>
      <span className="todoEditButtons">
        <button type="button" className="todoEditButton primary" onClick={save}>save</button>
        <button type="button" className="todoEditButton" onClick={onCancel}>cancel</button>
        {value && <button type="button" className="todoEditButton" onClick={() => onSave(null)}>stop repeating</button>}
      </span>
    </div>
  );
};
