function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function isValidDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === date;
}

export function getCalendarView(requestedMonth, now = new Date()) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(requestedMonth || ''));
  const selectedMonth = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, 1)
    : new Date(now.getFullYear(), now.getMonth(), 1);
  const year = selectedMonth.getFullYear();
  const month = selectedMonth.getMonth();
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const today = dateKey(now);
  const calendar = Array.from({ length: 42 }, (_, index) => {
    const day = new Date(year, month, index - offset + 1);
    return {
      label: day.getDate(),
      date: dateKey(day),
      currentMonth: day.getMonth() === month,
      today: dateKey(day) === today
    };
  });

  return {
    calendar,
    calendarTitle: new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(selectedMonth),
    previousMonth: monthKey(new Date(year, month - 1, 1)),
    selectedMonth: monthKey(selectedMonth),
    nextMonth: monthKey(new Date(year, month + 1, 1))
  };
}
