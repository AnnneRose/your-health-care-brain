import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateUrgency, summarizePersistentSymptoms } from '../src/services/symptoms.js';

test('flags recognized emergency warning phrases', () => {
  assert.equal(evaluateUrgency('I have trouble breathing').urgent, true);
  assert.equal(evaluateUrgency('My speech is slurred').urgent, true);
  assert.equal(evaluateUrgency('I have a mild headache').urgent, false);
});

test('groups repeated symptoms and preserves dates and severity', () => {
  const summary = summarizePersistentSymptoms([
    { symptom: 'Headache', severity: 3, symptom_date: '2026-12-01', urgent: 0 },
    { symptom: 'headache', severity: 7, symptom_date: '2026-12-03', urgent: 0 },
    { symptom: 'rash', severity: 2, symptom_date: '2026-12-04', urgent: 1 }
  ]);
  assert.equal(summary.length, 2);
  assert.equal(summary.find((item) => item.symptom === 'Headache').highestSeverity, 7);
  assert.equal(summary.find((item) => item.symptom === 'rash').urgent, true);
});
