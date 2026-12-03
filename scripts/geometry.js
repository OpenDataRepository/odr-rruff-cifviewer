#!/usr/bin/env node
// The Geometry report (geometry.js) of an AMC file, as the converter page's Geometry tab shows it:
// the cell, reciprocal cell, metrical matrices G and G*, and every atom within 4.0 A of each site.
//
//   node scripts/geometry.js file.amc [distance]   (distance in A, 4.0 if left out)

const fs = require('fs');
const path = require('path');

// The browser scripts declare globals; load them into one function scope with the DOM
// stubbed out, as the page would.
const ROOT = path.join(__dirname, '..');
const stub = `
var document = { getElementById: () => ({ addEventListener(){}, value:'', textContent:'', style:{}, children: [] }), querySelectorAll: () => [], addEventListener(){}, dispatchEvent(){} };
var window = { location: { search: '' }, addEventListener(){} };
var navigator = { clipboard: { writeText: () => Promise.resolve() } };
`;
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const lib = new Function(`${stub}
${read('spacegroups.js')}
${read('symmetry.js')}
${read('spacegroupdata.js')}
${read('unitcell.js')}
${read('geometry.js')}
${read('cif.js')}
${read('amc2cif.js')}
return { geometryReportFromAmc };`)();

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/geometry.js file.amc');
  process.exit(1);
}
const cutoff = process.argv[3] ? Number(process.argv[3]) : undefined;
if (cutoff !== undefined && !(cutoff > 0)) {
  console.error('The distance has to be a number above 0.');
  process.exit(1);
}
console.log(lib.geometryReportFromAmc(fs.readFileSync(file, 'utf8'), cutoff));
