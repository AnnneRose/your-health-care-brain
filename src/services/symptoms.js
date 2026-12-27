const urgentRules = [
  {
    terms: ['trouble breathing', 'difficulty breathing', 'cannot breathe', 'shortness of breath'],
    reason: 'Breathing difficulty can need immediate medical attention.'
  },
  {
    terms: ['severe chest pain', 'crushing chest pain', 'chest pressure'],
    reason: 'Severe chest pain or pressure can need immediate medical attention.'
  },
  {
    terms: ['face drooping', 'sudden weakness', 'slurred speech', 'speech is slurred', 'stroke symptoms'],
    reason: 'Sudden weakness, facial changes, or speech changes can be an emergency.'
  },
  {
    terms: ['severe bleeding', 'uncontrolled bleeding'],
    reason: 'Uncontrolled bleeding can need emergency care.'
  },
  {
    terms: ['throat swelling', 'tongue swelling', 'severe allergic reaction'],
    reason: 'Throat or tongue swelling can quickly become an emergency.'
  },
  {
    terms: ['loss of consciousness', 'passed out and not waking', "fainted", "not waking up", 'unresponsive', "fainting"],
    reason: 'Loss of consciousness can need emergency assessment.'
  }
];

export function evaluateUrgency(text = '') {
  const normalized = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  const match = urgentRules.find((rule) =>
    rule.terms.some((term) => normalized.includes(term))
  );

  return match
    ? { urgent: true, reason: match.reason }
    : { urgent: false, reason: '' };
}

export function summarizePersistentSymptoms(symptoms) {
  const grouped = new Map();
  for (const entry of symptoms) {
    const key = entry.symptom.trim().toLowerCase();
    if (!grouped.has(key)) {
      grouped.set(key, { symptom: entry.symptom, count: 0, dates: [], highestSeverity: 0, urgent: false });
    }
    const group = grouped.get(key);
    group.count += 1;
    group.dates.push(entry.symptom_date);
    group.highestSeverity = Math.max(group.highestSeverity, entry.severity);
    group.urgent ||= Boolean(entry.urgent);
  }

  return [...grouped.values()]
    .filter((group) => group.count > 1 || group.urgent)
    .sort((left, right) => Number(right.urgent) - Number(left.urgent) || right.count - left.count);
}
