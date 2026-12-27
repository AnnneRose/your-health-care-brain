const tabs = [...document.querySelectorAll('[data-tab]')];
const panels = [...document.querySelectorAll('[data-view]')];

function activate(viewName, updateHash = true) {
  for (const panel of panels) {
    const active = panel.dataset.view === viewName;
    panel.hidden = !active;
    panel.classList.toggle('is-visible', active);
  }
  for (const tab of tabs) {
    const active = tab.dataset.tab === viewName;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-current', active ? 'page' : 'false');
  }
  if (updateHash) history.replaceState(null, '', `#${viewName}`);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

for (const tab of tabs) tab.addEventListener('click', () => activate(tab.dataset.tab));
for (const button of document.querySelectorAll('[data-go]')) {
  button.addEventListener('click', () => activate(button.dataset.go));
}
const initialView = location.hash.slice(1);
if (panels.some((panel) => panel.dataset.view === initialView)) activate(initialView, false);

async function readJsonResponse(response) {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    if (response.redirected && new URL(response.url).pathname === '/login') {
      throw new Error('Your session has expired. Sign in again, then retry.');
    }
    throw new Error(`The server returned a page instead of JSON (HTTP ${response.status}). Reload the app and try again.`);
  }
  return response.json();
}

const calendarDays = document.querySelector('.calendar-days');
if (calendarDays) {
  const detailPanel = document.querySelector('#calendar-day-detail');
  const detailTitle = document.querySelector('#selected-date-title');
  const detailEvents = document.querySelector('#selected-date-events');

  calendarDays.addEventListener('click', async (event) => {
    const day = event.target.closest('[data-calendar-date]');
    if (!day) return;

    for (const button of calendarDays.querySelectorAll('[data-calendar-date]')) {
      const selected = button === day;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    }

    const date = day.dataset.calendarDate;
    detailPanel.hidden = false;
    detailTitle.textContent = new Date(`${date}T12:00:00`).toLocaleDateString('en', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
    });
    detailEvents.replaceChildren(make('p', 'muted', 'Loading day details…'));

    try {
      const response = await fetch(`/calendar/day?date=${encodeURIComponent(date)}`, {
        headers: { Accept: 'application/json' }
      });
      const payload = await readJsonResponse(response);
      if (!response.ok) throw new Error(payload.error || 'Could not load this day.');
      renderDayDetails(payload, detailEvents);
    } catch (error) {
      detailEvents.replaceChildren(make('p', 'muted', error.message));
    }
  });

  document.querySelector('#close-day-detail').addEventListener('click', () => {
    detailPanel.hidden = true;
    for (const button of calendarDays.querySelectorAll('[data-calendar-date]')) {
      button.classList.remove('is-selected');
      button.setAttribute('aria-pressed', 'false');
    }
  });
}

function renderDayDetails(data, container) {
  container.replaceChildren();
  if (!data.appointments.length && !data.symptoms.length) {
    container.append(make('p', 'muted day-empty', 'No appointments or symptoms logged for this day.'));
    return;
  }

  if (data.appointments.length) {
    const group = make('section', 'day-event-group');
    group.append(make('h4', '', 'Appointments'));
    const list = make('ul', 'day-event-list');
    for (const appointment of data.appointments) {
      const time = appointment.appointment_time
        ? new Date(`1970-01-01T${appointment.appointment_time}:00`).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })
        : 'Time not set';
      const item = make('li', 'day-event-item');
      item.append(make('strong', '', appointment.title), make('span', 'day-event-time', time));
      const editButton = make('button', 'text-link day-edit-button', 'Edit');
      editButton.type = 'button';
      editButton.addEventListener('click', () => showRecordEditor('appointment', appointment));
      item.append(editButton);
      list.append(item);
    }
    group.append(list);
    container.append(group);
  }

  if (data.symptoms.length) {
    const group = make('section', 'day-event-group');
    group.append(make('h4', '', 'Symptoms'));
    const list = make('ul', 'day-event-list');
    for (const symptom of data.symptoms) {
      const item = make('li', `day-event-item ${symptom.urgent ? 'day-event-urgent' : ''}`);
      const description = make('div', 'day-symptom-copy');
      description.append(make('strong', '', symptom.symptom));
      if (symptom.details) description.append(make('span', 'day-symptom-description', symptom.details));
      const loggedAt = new Date(`${symptom.created_at.replace(' ', 'T')}Z`)
        .toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
      const meta = make('span', 'day-event-time', `Logged ${loggedAt} · intensity ${symptom.severity}/10`);
      item.append(description, meta);
      if (symptom.urgent) item.append(make('span', 'urgent-label', 'Urgent flag'));
      const editButton = make('button', 'text-link day-edit-button', 'Edit');
      editButton.type = 'button';
      editButton.addEventListener('click', () => showRecordEditor('symptom', symptom));
      item.append(editButton);
      list.append(item);
    }
    group.append(list);
    container.append(group);
  }
}

const recordEditor = document.querySelector('#record-editor');
const recordEditorForm = document.querySelector('#record-editor-form');

function showRecordEditor(type, record) {
  const fields = document.querySelector('#record-editor-fields');
  const title = document.querySelector('#record-editor-title');
  const error = document.querySelector('#record-editor-error');
  fields.replaceChildren();
  error.hidden = true;
  title.textContent = type === 'appointment' ? 'Edit appointment' : 'Edit symptom';
  recordEditorForm.dataset.type = type;
  recordEditorForm.dataset.id = record.id;

  function addInput(labelText, name, inputType, value, options = {}) {
    const label = make('label', 'record-editor-label', labelText);
    const input = document.createElement('input');
    input.name = name;
    input.type = inputType;
    input.value = value ?? '';
    input.required = true;
    for (const [key, optionValue] of Object.entries(options)) input[key] = optionValue;
    label.append(input);
    fields.append(label);
  }

  if (type === 'appointment') {
    addInput('Visit name', 'title', 'text', record.title, { maxLength: 100 });
    addInput('Date', 'appointment_date', 'date', record.appointment_date);
    addInput('Time', 'appointment_time', 'time', record.appointment_time);
  } else {
    addInput('Symptom', 'symptom', 'text', record.symptom, { maxLength: 120 });
    addInput('Date', 'symptom_date', 'date', record.symptom_date);
    addInput('Severity (1 to 10)', 'severity', 'number', record.severity, { min: 1, max: 10 });
    const label = make('label', 'record-editor-label', 'Details');
    const textarea = document.createElement('textarea');
    textarea.name = 'details';
    textarea.maxLength = 1000;
    textarea.rows = 4;
    textarea.value = record.details || '';
    label.append(textarea);
    fields.append(label);
  }
  recordEditor.showModal();
}

if (recordEditor && recordEditorForm) {
  document.querySelector('#close-record-editor').addEventListener('click', () => recordEditor.close());
  recordEditorForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const error = document.querySelector('#record-editor-error');
    const submit = recordEditorForm.querySelector('[type="submit"]');
    const type = recordEditorForm.dataset.type;
    const id = recordEditorForm.dataset.id;
    const csrfToken = recordEditorForm.elements._csrf.value;
    submit.disabled = true;
    error.hidden = true;
    try {
      const response = await fetch(`/${type === 'appointment' ? 'appointments' : 'symptoms'}/${id}/edit`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
        body: JSON.stringify(Object.fromEntries(new FormData(recordEditorForm)))
      });
      const result = await readJsonResponse(response);
      if (!response.ok) throw new Error(result.error || 'Could not save changes.');
      window.location.reload();
    } catch (saveError) {
      error.textContent = saveError.message;
      error.hidden = false;
      submit.disabled = false;
    }
  });
}

for (const button of document.querySelectorAll('.edit-symptom-button')) {
  button.addEventListener('click', () => showRecordEditor('symptom', {
    id: button.dataset.editSymptom,
    symptom: button.dataset.name,
    details: button.dataset.details,
    symptom_date: button.dataset.date,
    severity: button.dataset.severity
  }));
}

const severity = document.querySelector('#severity');
if (severity) severity.addEventListener('input', () => {
  document.querySelector('#severity-value').textContent = severity.value;
});

const meetingForm = document.querySelector('#meeting-form');
const recordStart = document.querySelector('#record-start');
const recordStop = document.querySelector('#record-stop');
const recordStatus = document.querySelector('#record-status');
const audioFile = document.querySelector('#audio-file');
const audioPreview = document.querySelector('#audio-preview');
let recorder;
let recordingParts = [];
let recordingUrl;

if (recordStart && navigator.mediaDevices?.getUserMedia && window.MediaRecorder) {
  recordStart.addEventListener('click', async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const options = MediaRecorder.isTypeSupported('audio/webm') ? { mimeType: 'audio/webm' } : undefined;
      recorder = new MediaRecorder(stream, options);
      recordingParts = [];
      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size) recordingParts.push(event.data);
      });
      recorder.addEventListener('stop', () => {
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(recordingParts, { type: recorder.mimeType || 'audio/webm' });
        const extension = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
        const transfer = new DataTransfer();
        transfer.items.add(new File([blob], `visit-recording.${extension}`, { type: blob.type }));
        audioFile.files = transfer.files;
        if (recordingUrl) URL.revokeObjectURL(recordingUrl);
        recordingUrl = URL.createObjectURL(blob);
        audioPreview.src = recordingUrl;
        audioPreview.hidden = false;
        recordStatus.textContent = `Recording ready (${(blob.size / 1024 / 1024).toFixed(1)} MB)`;
      });
      recorder.start();
      recordStart.disabled = true;
      recordStop.disabled = false;
      recordStatus.textContent = 'Recording…';
    } catch {
      recordStatus.textContent = 'Microphone unavailable. Choose an audio file instead.';
    }
  });
  recordStop.addEventListener('click', () => {
    if (recorder?.state === 'recording') recorder.stop();
    recordStart.disabled = false;
    recordStop.disabled = true;
  });
} else if (recordStart) {
  recordStart.disabled = true;
  recordStatus.textContent = 'Recording is unavailable here. Choose an audio file instead.';
}

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderMeetingResult(result) {
  const container = document.querySelector('#meeting-result');
  container.replaceChildren();
  const header = make('div', 'result-header');
  header.append(make('p', 'eyebrow', 'DRAFT VISIT SUMMARY'));
  header.append(make('h2', '', 'Review before saving'));
  header.append(make('p', 'muted', 'Check the wording and next steps against your memory of the visit.'));
  container.append(header);

  const summary = make('div', 'generated-summary');
  summary.append(make('p', 'eyebrow', 'SUMMARY'));
  summary.append(make('p', 'summary-copy', result.summary));
  container.append(summary);

  const taskSection = make('div', 'suggested-tasks');
  taskSection.append(make('p', 'eyebrow', 'POSSIBLE CARE INSTRUCTIONS'));
  taskSection.append(make('p', 'muted', 'These were extracted from the transcript. Select only instructions you agree were given.'));
  const taskForm = document.createElement('form');
  taskForm.className = 'instruction-review';
  const candidates = result.instructions.length ? result.instructions : [];
  for (const instruction of candidates) {
    const label = make('label', 'instruction-option');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.name = 'instructions';
    checkbox.value = instruction;
    checkbox.checked = true;
    label.append(checkbox, make('span', '', instruction));
    taskForm.append(label);
  }
  const manualLabel = make('label', 'manual-instruction-label');
  manualLabel.textContent = candidates.length ? 'Add another instruction' : 'Add an instruction you remember';
  const manualInput = document.createElement('input');
  manualInput.type = 'text';
  manualInput.maxLength = 240;
  manualInput.placeholder = 'Write a task to remember';
  manualLabel.append(manualInput);
  taskForm.append(manualLabel);
  const saveButton = make('button', 'button button-primary', 'Save selected as tasks');
  saveButton.type = 'submit';
  taskForm.append(saveButton);
  taskSection.append(taskForm);
  container.append(taskSection);

  taskForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const selected = [...taskForm.querySelectorAll('input[name="instructions"]:checked')].map((input) => input.value);
    if (manualInput.value.trim()) selected.push(manualInput.value.trim());
    saveButton.disabled = true;
    try {
      const response = await fetch(`/meetings/${result.id}/instructions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': meetingForm.elements._csrf.value },
        body: JSON.stringify({ instructions: selected })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Tasks could not be saved.');
      showToast(`${payload.saved} task${payload.saved === 1 ? '' : 's'} saved.`);
      saveButton.textContent = 'Tasks saved';
      const transcript = document.createElement('details');
      transcript.className = 'transcript-details';
      transcript.append(make('summary', '', 'View transcript'));
      transcript.append(make('p', '', result.transcript));
      container.append(transcript);
    } catch (error) {
      saveButton.disabled = false;
      showToast(error.message);
    }
  });

  const transcript = document.createElement('details');
  transcript.className = 'transcript-details';
  transcript.append(make('summary', '', 'View transcript'));
  transcript.append(make('p', '', result.transcript));
  container.append(transcript);
}

function showToast(message) {
  const toast = document.querySelector('#toast');
  toast.textContent = message;
  toast.classList.add('is-visible');
  window.setTimeout(() => toast.classList.remove('is-visible'), 3500);
}

if (meetingForm) {
  meetingForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errorBox = document.querySelector('#meeting-error');
    const submitButton = document.querySelector('#process-meeting');
    errorBox.hidden = true;
    submitButton.disabled = true;
    submitButton.textContent = 'Processing recording…';
    try {
      const response = await fetch('/meetings/transcribe', { method: 'POST', body: new FormData(meetingForm) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'The recording could not be processed.');
      renderMeetingResult(result);
      document.querySelector('#meeting-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      errorBox.textContent = error.message;
      errorBox.hidden = false;
    } finally {
      submitButton.disabled = false;
      submitButton.innerHTML = 'Transcribe and summarize <span aria-hidden="true">&rarr;</span>';
    }
  });
}
