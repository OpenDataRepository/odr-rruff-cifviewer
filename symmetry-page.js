// The symmetry page: every space group in the ODR symmetry database, and one group's symmetry
// operators. With ?UUID=<record uuid> in the URL it shows that group (for an AMCSD record's UUID,
// the group the record is in, see showAmcsdRecord); without one, the list of
// all groups, under headers for their crystal system and point group, one row per space group
// number. The data comes through the server (server.js /api/symmetry, or the plugin's REST
// routes when the WordPress plugin passes them in odrRruffSymmetry), which holds the API token.
(() => {

const config = window.odrRruffSymmetry || {};
const INDEX_URL = config.indexUrl || '/api/symmetry';
const RECORD_URL = config.recordUrl || '/api/symmetry/record/';
// An AMCSD record and its CIF files, the same routes the viewer uses.
const AMCSD_RECORD_URL = config.amcsdRecordUrl || '/api/record/';
const FILE_URL = config.fileUrl || '/api/file/';

// The number after a ":" in a space group name (data/SpaceGroupData.txt). The monoclinic
// settings 1, 2, 3 are shown by number with the axis their 2-fold axis is parallel to; the
// rhombohedral groups' 4 and 5 are only our own codes, so those show just the name.
const MONOCLINIC_AXES = { 1: 'c', 2: 'b', 3: 'a' };
const AXES_NAMES = { 4: 'hexagonal axes', 5: 'rhombohedral axes' };
const axisText = setting => `2-fold ∥ ${MONOCLINIC_AXES[setting]}`;
// Plain text, for the detail page and notes: "setting 1 (2-fold ∥ c)", "hexagonal axes".
function settingText(setting) {
  if (MONOCLINIC_AXES[setting]) return `setting ${setting} (${axisText(setting)})`;
  return AXES_NAMES[setting] || `setting ${setting}`;
}
// HTML, for the labels in the list: "<b>1</b> 2-fold ∥ c", "hexagonal".
function settingTag(setting) {
  if (MONOCLINIC_AXES[setting]) return `<b>${setting}</b> ${escapeHtml(axisText(setting))}`;
  return escapeHtml((AXES_NAMES[setting] || `setting ${setting}`).replace(/ axes$/, ''));
}

const SYSTEM_LABELS = {
  triclinic: 'Triclinic',
  monoclinic: 'Monoclinic',
  orthorhombic: 'Orthorhombic',
  tetragonal: 'Tetragonal',
  hexagonal: 'Hexagonal',
  cubic: 'Cubic',
};

const view = document.getElementById('symmetryView');

// An ODR search of AMCSD for one space group symbol: the search key is JSON of the AMCSD
// space group field (7204) and the database's datatype (771), base64url-encoded the way ODR
// does it, after the search stub. The "0" in the stub uses the database's default theme.
const AMCSD_SEARCH_URL = 'https://www.rruff.net/odr/amcsd#/odr/search/display/0/';
function b64EncodeUnicode(str) {
  return btoa(encodeURIComponent(str).replace(/%([0-9A-F]{2})/g, (m, p1) => String.fromCharCode(parseInt(p1, 16))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const amcsdSearchUrl = symbol => AMCSD_SEARCH_URL + b64EncodeUnicode(JSON.stringify({ 7204: symbol, dt_id: '771' }));

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Split a name such as "*I2/a:2[.25,0,.25]" into its symbol, setting and origin shift.
function parseName(name) {
  const m = /^\*?([^:[]+)(?::(\d+))?(?:\[([^\]]*)\])?$/.exec(name.trim());
  if (!m) return { symbol: name, setting: null, shift: null };
  return { symbol: m[1], setting: m[2] ? Number(m[2]) : null, shift: m[3] ? m[3].split(',') : null };
}

// Symbol as HTML: "-4" gets an overbar, "2_1" a subscript (P-42_1c -> P4̄2₁c).
function symbolHtml(symbol) {
  return String(symbol).replace(/(-?)(\d)(?:_(\d))?|[^-\d]+|-/g, (all, bar, digit, sub) => {
    if (digit === undefined) return escapeHtml(all);
    const d = bar ? `<span class="sg-bar">${digit}</span>` : digit;
    return sub ? `${d}<sub>${sub}</sub>` : d;
  });
}

const VULGAR = { '1/2': '½', '1/3': '⅓', '2/3': '⅔', '1/4': '¼', '3/4': '¾', '1/6': '⅙', '5/6': '⅚', '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞' };

// An origin shift component (".25", "-1/12", "0") as a fraction.
function shiftText(value) {
  let num, den;
  if (value.includes('/')) {
    [num, den] = value.split('/').map(Number);
  } else {
    const x = Number(value);
    den = [1, 2, 3, 4, 6, 8, 12, 24].find(d => Math.abs(x * d - Math.round(x * d)) < 1e-6) || 1;
    num = Math.round(x * den);
  }
  if (!num) return '0';
  const sign = num < 0 ? '-' : '';
  const frac = `${Math.abs(num)}/${den}`;
  return den === 1 ? `${sign}${Math.abs(num)}` : sign + (VULGAR[frac] || frac);
}

const shiftLabel = shift => `origin shifted from the standard setting by (${shift.map(shiftText).join(', ')})`;

// The page's own path with a trailing slash (/symmetry.html/?UUID=..., /symmetry/?UUID=...).
const pagePath = location.pathname.replace(/\/?$/, '/');
const detailUrl = uuid => `${pagePath}?UUID=${encodeURIComponent(uuid)}`;
const homeUrl = number => pagePath + (number ? `#sg-${number}` : '');

async function getJson(url) {
  const headers = config.restNonce ? { 'X-WP-Nonce': config.restNonce } : {};
  const res = await fetch(url, { headers });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.message) || `Request failed: ${res.status}`);
  return data;
}

function showStatus(message, isError) {
  view.innerHTML = `<p class="sg-status${isError ? ' sg-error' : ''}">${message}</p>`;
}

// Items grouped by key(item), in the order each key first appears.
function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) {
    const k = key(item);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(item);
  }
  return groups;
}

const byNumber = (a, b) => a.number - b.number || a.id - b.id;

// --- The list of every group ---

function groupLink(group) {
  const { symbol, shift } = parseName(group.name);
  const note = shift ? `<span class="sg-shift" title="${escapeHtml(shiftLabel(shift))}">${escapeHtml(shift.map(shiftText).join(','))}</span>` : '';
  return `<a class="sg-link${shift ? ' sg-shifted' : ''}" href="${escapeHtml(detailUrl(group.uuid))}"><span>${symbolHtml(symbol)}</span>${note}</a>`;
}

// One space group number's row. Groups with settings (monoclinic unique axes, rhombohedral
// axes) get one line per setting, labelled with it; the others share one unlabelled line.
function numberRow(number, groups) {
  const bySetting = groupBy(groups, g => parseName(g.name).setting);
  const labelled = [...bySetting.keys()].some(s => s !== null);
  const lines = [...bySetting].sort(([a], [b]) => (a ?? 99) - (b ?? 99)).map(([setting, unsorted]) => {
    // Origin-shifted entries go right after the symbol they shift.
    const symbols = unsorted.map(g => parseName(g.name).symbol);
    const list = unsorted.map((g, i) => [symbols.indexOf(symbols[i]), i, g]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(e => e[2]);
    // "1 2-fold ∥ c" or "hexagonal", so each line says which setting it is; a symbol with none says so too.
    const label = !labelled ? ''
      : setting === null ? '<span class="sg-setting">no setting</span>'
      : `<span class="sg-setting">${settingTag(setting)}</span>`;
    return `<div class="sg-line">${label}<span class="sg-symbols">${list.map(groupLink).join('')}</span></div>`;
  });
  return `<tr id="sg-${number}"><th scope="row">${number}</th><td>${lines.join('')}</td></tr>`;
}

function renderIndex(groups) {
  const sorted = [...groups].sort(byNumber);
  const systems = groupBy(sorted, g => g.system);
  const range = list => { const numbers = list.map(g => g.number); return `${Math.min(...numbers)}-${Math.max(...numbers)}`; };
  // Each system as a pill with its space group numbers.
  const nav = [...systems].map(([s, list]) => `<a class="sg-nav-pill" href="#sg-system-${escapeHtml(s)}">${escapeHtml(SYSTEM_LABELS[s] || s)}<span class="sg-nav-range">${range(list)}</span></a>`).join('');

  const sections = [...systems].map(([system, list]) => {
    const pointGroups = [...groupBy(list, g => g.pointGroup)].map(([pointGroup, pgList]) => {
      const rows = [...groupBy(pgList, g => g.number)].map(([number, n]) => numberRow(number, n)).join('');
      return `<h3>Point group ${symbolHtml(pointGroup)}</h3><table class="sg-rows"><tbody>${rows}</tbody></table>`;
    }).join('');
    const note = system === 'monoclinic'
      ? '<p class="sg-note">Each monoclinic space group is listed in three settings, 1, 2 and 3, where the symmetry axis is parallel to c, b or a, respectively.</p>'
      : '';
    return `<section class="sg-system" id="sg-system-${escapeHtml(system)}">
      <h2>${escapeHtml(SYSTEM_LABELS[system] || system)} <span class="sg-range">space groups ${range(list)}</span></h2>
      ${note}
      ${pointGroups}
    </section>`;
  }).join('');

  view.innerHTML = `
    <h1>Space Group Symmetries</h1>
    <p class="sg-intro">The space groups used in RRUFF and for the IMA minerals. The small numbers after some symbols, such as <span class="sg-shift">0,0,¼</span>, are a translation of the origin from the standard setting.</p>
    <nav class="sg-nav">${nav}</nav>
    ${sections}`;

  // The browser's own jump to #sg-12 runs before the rows exist.
  if (location.hash) {
    const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target) target.scrollIntoView();
  }
}

// --- One group's operators ---

const fieldValues = record => Object.fromEntries((record.fields || []).map(f => [f.field_name, f.value]));

// One operator per line; generator lines start with their order ("2:-x,-y,-z").
function lines(value) {
  return String(value || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
    const m = /^(\d+):(.*)$/.exec(line);
    return m ? { order: m[1], text: m[2] } : { order: '', text: line };
  });
}

// A matrix line: rows split by tabs, entries by spaces ("1 0 0 1/2\t0 1 0 0\t0 0 1 0").
function matrixHtml(text) {
  const rows = text.split('\t').map(r => r.trim().split(/\s+/)).filter(r => r[0] !== '');
  const body = rows.map(r => `<tr>${r.map(v => `<td>${escapeHtml(v)}</td>`).join('')}</tr>`).join('');
  return `<table class="sg-matrix"><tbody>${body}</tbody></table>`;
}

const opText = text => escapeHtml(text.replace(/,/g, ', '));

// A table of operators: the text form beside the matrix form, matched by line.
function operatorTable(title, formLabel, texts, matrices, withOrder) {
  const ops = lines(texts), ms = lines(matrices);
  const count = Math.max(ops.length, ms.length);
  if (!count) return '';
  const rows = Array.from({ length: count }, (_, i) => {
    const op = ops[i] || ms[i];
    const first = withOrder ? escapeHtml(op.order) : i + 1;
    return `<tr><td class="sg-num">${first}</td><td class="sg-op">${ops[i] ? opText(ops[i].text) : ''}</td><td>${ms[i] ? matrixHtml(ms[i].text) : ''}</td></tr>`;
  }).join('');
  return `<section class="sg-ops">
    <h2>${title} <span class="sg-range">${count}</span></h2>
    <table class="sg-op-table">
      <thead><tr><th>${withOrder ? 'Order' : '#'}</th><th>${formLabel}</th><th>Matrix form</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </section>`;
}

function renderDetail(record, groups, from) {
  const f = fieldValues(record);
  const name = f.SpaceGroupName || '';
  const { symbol, setting, shift } = parseName(name);
  const number = Number(f.SpaceGroupNumber) || 0;
  const system = f.CrystalSystem || '';

  const facts = [
    ['Space group number', number || ''],
    ['Crystal system', escapeHtml(SYSTEM_LABELS[system] || system)],
    ['Point group', symbolHtml(f.PointGroup || '')],
    ['Lattice', escapeHtml(f.Lattice || '')],
    ['Setting', setting ? escapeHtml(settingText(setting).replace(/^setting /, '').replace(/^./, c => c.toUpperCase())) : ''],
    ['Origin', shift ? escapeHtml(shiftLabel(shift)) : ''],
    ['Name in the database', escapeHtml(name)],
  ].filter(([, v]) => v !== '').map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');

  const others = (groups || []).filter(g => g.number === number && g.uuid !== record.record_uuid).sort(byNumber);
  const othersHtml = others.length ? `<section class="sg-others">
      <h2>Other symbols or settings for space group ${number}</h2>
      <div class="sg-symbols">${others.map(g => {
        const p = parseName(g.name);
        const note = [p.setting && settingText(p.setting), p.shift && shiftLabel(p.shift)].filter(Boolean).join(', ');
        return `<a class="sg-link" href="${escapeHtml(detailUrl(g.uuid))}"><span>${symbolHtml(p.symbol)}</span>${note ? `<span class="sg-shift">${escapeHtml(note)}</span>` : ''}</a>`;
      }).join('')}</div>
    </section>` : '';

  view.innerHTML = `
    <nav class="sg-back"><a href="${escapeHtml(homeUrl(number))}">&larr; All space groups</a></nav>
    ${from ? `<p class="sg-from">${from}</p>` : ''}
    <section class="sg-about">
      <h1>${symbolHtml(symbol)}</h1>
      <dl class="sg-facts">${facts}</dl>
    </section>
    ${othersHtml}
    ${operatorTable('Generators', '(x,y,z) form', f['Generator XYZs'], f['Generator Ms'], true)}
    ${operatorTable('Symmetry operators', '(x,y,z) form', f.SymmetryOpXYZs, f.SymmetryOpMs, false)}
    ${operatorTable('Reciprocal space operators', '(h,k,l) form', f.SymmetryOphkl, f.ReciprocalSymmetryOpM, false)}
    <section class="sg-amcsd">
      <h2>AMCSD datasets</h2>
      <a class="sg-link" href="${escapeHtml(amcsdSearchUrl(symbol))}" target="_blank" rel="noopener">All AMCSD datasets with space group&nbsp;<span>${symbolHtml(symbol)}</span>&nbsp;&#8599;</a>
    </section>`;
  alignColumns();
}

// Give each column of the operator tables the width of its widest one, so the column lines
// match from table to table.
function alignColumns() {
  const heads = [...view.querySelectorAll('.sg-op-table thead tr')].map(tr => [...tr.children]);
  for (const row of heads) for (const th of row) th.style.removeProperty('width');
  const widths = [0, 1, 2].map(i => Math.max(...heads.map(row => row[i] ? row[i].getBoundingClientRect().width : 0)));
  for (const row of heads) row.forEach((th, i) => th.style.setProperty('width', `${Math.ceil(widths[i])}px`, 'important'));
}

// --- An AMCSD record's space group ---
// ?UUID= can also be an AMCSD record (the "Symmetry" button on its page): the page reads the
// record's space group from its CIF (original, then minimal) with cif.js, or else from the
// cell line of its AMC file, and shows that entry of the list: the setting from the cell
// angles, and a starred entry when the structure is given with a shifted origin.

const sameShift = (p, q) => p && q && p.every(([n, d], i) => n * q[i][1] === q[i][0] * d);

// The list's name for `name` in `setting` ('' for none), at origin shift p (null for none).
// A shift the list has no starred entry for gives the plain entry and a note.
function listName(name, setting, p, groups) {
  const key = name + (setting ? `:${setting}` : '');
  if (!p || p.every(([n]) => n === 0)) return { key };
  const starred = groups.find(g => g.name.startsWith(`*${key}[`) &&
    sameShift(SpaceGroupSymmetry.parseOriginShift(g.name.slice(g.name.indexOf('['))), p));
  if (starred) return { key: starred.name };
  return { key, note: `its origin is shifted by (${p.map(SpaceGroupSymmetry.formatShiftValue).join(', ')}), which the list has no entry for` };
}

// The group from one CIF's text: { name, setting, p } as amcSpaceGroupFromCif works it out.
function groupFromCif(text) {
  const data = parseCIF(text);
  const angle = tag => (getTag(data, tag) || '').replace(/\(\d+\)$/, '');
  const cell = { alpha: angle('_cell_angle_alpha'), beta: angle('_cell_angle_beta'), gamma: angle('_cell_angle_gamma') };
  if (!cell.alpha || !cell.beta || !cell.gamma) throw new Error('no cell angles');
  const { symbol, setting, shiftLine } = amcSpaceGroupFromCif(data, resolveSpaceGroup(data), cell);
  return { name: symbol.replace(/^\*|:.*$/g, ''), setting, p: shiftLine ? SpaceGroupSymmetry.parseOriginShift(shiftLine) : null };
}

// The group from the first cell line of an AMC file ("a b c alpha beta gamma group", a
// starred group's shift on the line after it).
function groupFromAmc(text) {
  const S = SpaceGroupSymmetry;
  const lines = normalizeMinusSigns(text).split(/\r?\n/).map(l => l.trim());
  const at = lines.findIndex(l => /^(-?[\d.]+\s+){6}\S+$/.test(l));
  if (at === -1) throw new Error('no cell line');
  const [, , , alpha, beta, gamma, raw] = lines[at].split(/\s+/);
  const name = raw.replace(/^\*/, '');
  const settings = S.groupSettings(SPACE_GROUP_GENERATORS, name);
  if (!settings.length) throw new Error(`${name} is not in the space group list`);
  const setting = S.settingFromCell({ alpha, beta, gamma }, settings);
  if (!settings.includes(setting)) throw new Error(S.missingSettingMessage(name, setting, settings));
  const p = raw.startsWith('*') ? S.parseOriginShift(lines[at + 1]) : null;
  // A shift that can't be read still leaves the group itself, shown at its default origin.
  const note = raw.startsWith('*') && !p ? `its origin shift "${lines[at + 1] || ''}" could not be read` : '';
  return { name, setting, p, note };
}

// The record's space group: { name, setting, p, source }, from the first source that gives one.
async function amcsdGroup(record) {
  const field = name => (record.fields || []).find(f => f.field_name === name);
  const file = name => { const f = field(name); return f && Array.isArray(f.files) ? f.files[0] : undefined; };
  const sources = [
    ['original CIF', () => file('Original CIF') && getJson(FILE_URL + encodeURIComponent(file('Original CIF').file_uuid)).then(r => r.text), groupFromCif],
    ['minimal CIF', async () => (field('Minimal CIF Contents') || {}).value ||
      (file('Minimal CIF') && (await getJson(FILE_URL + encodeURIComponent(file('Minimal CIF').file_uuid))).text), groupFromCif],
    ['AMC file', async () => (field('AMC File Contents') || {}).value, groupFromAmc],
  ];
  const problems = [];
  for (const [source, getText, read] of sources) {
    try {
      const text = await getText();
      if (!text) continue;
      return { ...read(text), source };
    } catch (err) {
      problems.push(`${source}: ${err.message}`);
    }
  }
  throw new Error(`Could not work out the record's space group${problems.length ? ` (${problems.join('; ')})` : ''}.`);
}

async function showAmcsdRecord(uuid, groups) {
  const record = await getJson(AMCSD_RECORD_URL + encodeURIComponent(uuid));
  const amcsd = ((record.fields || []).find(f => f.field_name === 'database_code_amcsd') || {}).value;
  const mineral = ((record.fields || []).find(f => f.field_name === 'Mineral') || {}).value;
  const recordLabel = escapeHtml([mineral, amcsd && `AMCSD ${amcsd}`].filter(Boolean).join(', ') || `record ${uuid}`);
  const group = await amcsdGroup(record);
  const { name, setting, p, source } = group;
  const listed = listName(name, setting, p, groups);
  const { key } = listed;
  const note = group.note || listed.note;
  const entry = groups.find(g => g.name === key);
  const from = `Space group of ${recordLabel}, from its ${escapeHtml(source)}${note ? ` (${escapeHtml(note)})` : ''}.`;
  if (!entry) {
    const number = Number(Object.keys(SPACE_GROUP_TABLE).find(n => SPACE_GROUP_TABLE[n].includes(name))) || 0;
    showStatus(`${from} ${escapeHtml(key)} is not in the symmetry database. <a href="${escapeHtml(homeUrl(number))}">See space group${number ? ` ${number}` : 's'}</a>.`, true);
    return;
  }
  renderDetail(await getJson(RECORD_URL + encodeURIComponent(entry.uuid)), groups, from);
}

async function init() {
  if (!view) return;
  const uuid = new URLSearchParams(location.search).get('UUID');
  if (uuid && !/^[0-9a-fA-F]{1,64}$/.test(uuid)) {
    showStatus(`"${escapeHtml(uuid)}" is not a record UUID. <a href="${escapeHtml(homeUrl())}">See all space groups</a>.`, true);
    return;
  }
  showStatus('Loading…');
  try {
    if (uuid) {
      // A UUID in the list is a symmetry record; any other is taken as an AMCSD record.
      // Without the list, the symmetry record is tried first.
      const index = await getJson(INDEX_URL).catch(() => null);
      const groups = index && index.groups;
      const inList = groups && groups.some(g => g.uuid === uuid.toLowerCase());
      if (inList) {
        renderDetail(await getJson(RECORD_URL + encodeURIComponent(uuid)), groups);
      } else if (groups) {
        await showAmcsdRecord(uuid, groups);
      } else {
        renderDetail(await getJson(RECORD_URL + encodeURIComponent(uuid)), null);
      }
    } else {
      renderIndex((await getJson(INDEX_URL)).groups || []);
    }
  } catch (err) {
    const home = uuid ? ` <a href="${escapeHtml(homeUrl())}">See all space groups</a>.` : '';
    showStatus(`Could not load the symmetry data: ${escapeHtml(err.message)}${home}`, true);
  }
}

init();

})();
