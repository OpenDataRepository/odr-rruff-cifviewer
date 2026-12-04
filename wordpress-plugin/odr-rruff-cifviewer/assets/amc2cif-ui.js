let currentAmcFileName = '';

setupDropZone(document.getElementById('amcFileInput'));

// Converts AMC text to a CIF in the AMC -> CIF box and shows its unit cell, for a
// dropped .amc file or the AMC file of the record fetched from the API.
function showCifFromAmc(fileName, text, doneMessage = '') {
  currentAmcFileName = fileName;
  const status = document.getElementById('amcToCifStatus');
  const output = document.getElementById('amcToCifOutput');
  try {
    output.value = toAscii(buildCifFromAmc(text, imaIdealFormula(currentApiRecord)));
    status.textContent = doneMessage;
  } catch (err) {
    output.value = '';
    status.textContent = `Error: ${err.message}`;
  }
  autoSizeTextarea(output);
  updateSendAmcToCifBtn();
  renderUnitCell(fileName, () => unitCellFromAmc(text));
  renderGeometry(fileName, text);
}

// The Geometry tab (geometry.js): the cell, reciprocal cell, metrical matrices and the atoms
// near each site of the AMC file, within the distance in the tab's box (4.0 A to start).
// The WordPress page only has the tab for logged-in users.
let geometrySource = null; // { fileName, text } of the AMC file last shown, for a new distance

function geometryCutoff() {
  const input = document.getElementById('geometryCutoff');
  const value = input ? parseFloat(input.value) : NaN;
  return value > 0 ? value : null;
}

function renderGeometry(fileName, text) {
  const section = document.getElementById('geometrySection');
  if (!section) return;
  geometrySource = { fileName, text };
  const output = document.getElementById('geometryOutput');
  const status = document.getElementById('geometryStatus');
  section.hidden = false;
  const cutoff = geometryCutoff();
  if (!cutoff) {
    status.textContent = 'The distance has to be a number above 0.';
    return;
  }
  try {
    output.value = geometryReportFromAmc(text, cutoff);
    status.textContent = `From ${fileName}: every atom within ${cutoff} Å of each site.`;
  } catch (err) {
    output.value = '';
    status.textContent = `Error: ${err.message}`;
  }
  autoSizeTextarea(output);
}

const geometryCutoffInput = document.getElementById('geometryCutoff');
if (geometryCutoffInput) {
  geometryCutoffInput.addEventListener('input', () => {
    if (geometrySource) renderGeometry(geometrySource.fileName, geometrySource.text);
  });
}

const copyGeometryBtn = document.getElementById('copyGeometryBtn');
if (copyGeometryBtn) copyGeometryBtn.addEventListener('click', () => copyTextarea('geometryOutput'));

// The record's "AMC File Contents" field is the whole AMC file as text. Named the
// way AMCSD names its downloads ("Mineral__<code>.amc").
function showCifFromApiRecord(apiRecord) {
  const text = getApiField(apiRecord, 'AMC File Contents');
  if (!text) return;
  const name = [getApiField(apiRecord, 'Mineral'), getApiField(apiRecord, 'database_code_amcsd')].filter(Boolean).join('__');
  showCifFromAmc(`${name || 'record'}.amc`, text, "Made from the record's AMC file.");
}

document.getElementById('amcFileInput').addEventListener('change', event => {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => showCifFromAmc(file.name, reader.result);
  reader.readAsText(file);
});

document.getElementById('copyAmcToCifBtn').addEventListener('click', () => copyTextarea('amcToCifOutput'));

// An "are you sure" box over a dimmed page, drawn by the page itself (the browser's own confirm()
// looks different everywhere and some embedded browsers block it). Resolves true for the confirm
// button; Cancel, Escape or a click on the dimmed page resolve false. Cancel has the focus first,
// so a stray Enter doesn't send.
function confirmOverlay({ title, body, confirmLabel }) {
  return new Promise(resolve => {
    const host = document.querySelector('.cif-viewer-app') || document.body;
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    const box = document.createElement('div');
    box.className = 'confirm-box';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'confirmOverlayTitle');
    const heading = Object.assign(document.createElement('h3'), { id: 'confirmOverlayTitle', textContent: title });
    const buttons = document.createElement('div');
    buttons.className = 'confirm-buttons';
    const cancel = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Cancel', className: 'confirm-cancel' });
    const ok = Object.assign(document.createElement('button'), { type: 'button', textContent: confirmLabel, className: 'confirm-ok' });
    // The plugin's buttons keep the WordPress theme's look through this class.
    if (host !== document.body) [cancel, ok].forEach(b => b.classList.add('cif-viewer-btn'));
    buttons.append(cancel, ok);
    box.append(heading, body, buttons);
    overlay.append(box);

    const previousFocus = document.activeElement;
    const close = answer => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      if (previousFocus && previousFocus.focus) previousFocus.focus();
      resolve(answer);
    };
    const onKey = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close(false);
      } else if (event.key === 'Tab') {
        // Keep the focus on the two buttons while the box is open.
        event.preventDefault();
        (document.activeElement === cancel ? ok : cancel).focus();
      }
    };
    cancel.addEventListener('click', () => close(false));
    ok.addEventListener('click', () => close(true));
    overlay.addEventListener('click', event => {
      if (event.target === overlay) close(false);
    });
    document.addEventListener('keydown', onKey, true);
    host.append(overlay);
    cancel.focus();
  });
}

// Send is only usable with a CIF in the box and a record (?UUID=) to send it to.
function updateSendAmcToCifBtn() {
  document.getElementById('sendAmcToCifBtn').disabled = !recordId || !document.getElementById('amcToCifOutput').value;
}

// A Send button that writes a box's text to the record in the page URL, after asking first:
// the CIF from AMC -> CIF to its Minimal CIF file and Minimal CIF Contents text, and the AMC file
// from CIF -> AMC to its AMC File and AMC File Contents text.
function setupRecordSend({ buttonId, statusId, outputId, what, label, fields, send, updateButton }) {
  document.getElementById(buttonId).addEventListener('click', async () => {
    const text = document.getElementById(outputId).value;
    if (!recordId || !text) return;
    const uuid = recordId.trim();
    const message = document.createElement('p');
    message.append(
      `It replaces the ${label} of record `,
      Object.assign(document.createElement('code'), { textContent: uuid }),
      `: both ${fields}. The old ones can't be brought back.`,
    );
    const sure = await confirmOverlay({
      title: `Are you sure you want to send this ${what} to the database?`,
      body: message,
      confirmLabel: 'Yes, send it',
    });
    if (!sure) return;

    const button = document.getElementById(buttonId);
    const status = document.getElementById(statusId);
    button.disabled = true;
    status.textContent = 'Sending...';
    try {
      const { replaced, fileName } = await send(uuid, text);
      // ODR prepares a new file in the background, so its download can fail for a little while.
      status.textContent = (replaced
        ? `Sent as ${fileName}. It replaced the old ${label}.`
        : `Sent as ${fileName}.`) +
        ' The download may take a moment to be ready: if it gives an error at first, wait a bit and try again.';
    } catch (err) {
      status.textContent = `Error: ${err.message}`;
    } finally {
      updateButton();
    }
  });
}

setupRecordSend({
  buttonId: 'sendAmcToCifBtn', statusId: 'sendAmcToCifStatus', outputId: 'amcToCifOutput',
  what: 'CIF', label: 'minimal CIF', fields: 'the Minimal CIF file and the Minimal CIF Contents text',
  send: sendMinimalCif, updateButton: updateSendAmcToCifBtn,
});

setupRecordSend({
  buttonId: 'sendHeaderBtn', statusId: 'sendHeaderStatus', outputId: 'amcHeaderOutput',
  what: 'AMC file', label: 'AMC file', fields: 'the AMC File and the AMC File Contents text',
  send: sendAmcFile, updateButton: updateSendHeaderBtn,
});
