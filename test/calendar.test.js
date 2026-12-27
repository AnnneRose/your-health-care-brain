import test from 'node:test';
import assert from 'node:assert/strict';
import { getCalendarView, isValidDate } from '../src/services/calendar.js';

test('date validation accepts real calendar dates only', () => {
  assert.equal(isValidDate('2024-02-29'), true);
  assert.equal(isValidDate('2026-02-31'), false);
  assert.equal(isValidDate('2026-13-01'), false);
  assert.equal(isValidDate('not-a-date'), false);
});

test('calendar navigation crosses year boundaries', () => {
  const view = getCalendarView('2027-01', new Date(2026, 11, 27));
  assert.equal(view.calendarTitle, 'January 2027');
  assert.equal(view.previousMonth, '2026-12');
  assert.equal(view.nextMonth, '2027-02');
  assert.equal(view.calendar.length, 42);
  assert.equal(view.calendar[0].date, '2026-12-28');
  const currentMonth = getCalendarView('2026-12', new Date(2026, 11, 27));
  assert.equal(currentMonth.calendar.find((day) => day.today).date, '2026-12-27');
});

test('invalid month values fall back to the current month', () => {
  const view = getCalendarView('2026-13', new Date(2026, 6, 9));
  assert.equal(view.selectedMonth, '2026-07');
  assert.equal(view.calendarTitle, 'July 2026');
});
