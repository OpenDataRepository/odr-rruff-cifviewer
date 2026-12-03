// Geometry of the inside of the unit cell, from an AMC file, laid out like the METRIC program's
// output (Bartelmehs, Boisen, Gibbs and Downs): the cell and its reciprocal cell, the metrical
// matrix G and its inverse G*, and for each site of the asymmetric unit (each atom row of the
// AMC file) every atom closer than a cutoff distance (4.0 A for now), with its distance and
// coordinates. Bonds (which of those atoms are bonded, by their chemistry), angles and
// polyhedra come later.
//
// Distances are worked out in the crystal's own (fractional) coordinates with G: for an atom
// at v and another at u, v1 = u - v and the distance squared is v1^t G v1. The atoms are
// every atom of the unit cell (UnitCell.expandAtoms) and their copies in the neighbouring
// cells (u + t for whole-cell shifts t).
//
// Shared by the browser (as Geometry) and Node (via require).
const Geometry = (() => {
const CUTOFF = 4.0;
// Atoms closer than this (in A) are the same position: another element sharing the site, or
// a site split over copies close together. They aren't neighbours.
const SAME_POSITION = 0.05;

const toRad = deg => (deg * Math.PI) / 180;
const toDeg = rad => (rad * 180) / Math.PI;

// Metrical matrix G of a cell { a, b, c, alpha, beta, gamma } (angles in degrees).
function metricalMatrix({ a, b, c, alpha, beta, gamma }) {
  const cos = deg => Math.cos(toRad(deg));
  return [
    [a * a, a * b * cos(gamma), a * c * cos(beta)],
    [a * b * cos(gamma), b * b, b * c * cos(alpha)],
    [a * c * cos(beta), b * c * cos(alpha), c * c],
  ];
}

function determinant(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
}

function inverse(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const det = determinant(m);
  return [
    [e * i - f * h, c * h - b * i, b * f - c * e],
    [f * g - d * i, a * i - c * g, c * d - a * f],
    [d * h - e * g, b * g - a * h, a * e - b * d],
  ].map(row => row.map(v => v / det));
}

// The cell a metrical matrix stands for: lengths from the diagonal, angles from the cosines
// off it (cos alpha = G23 / (b c), and so on). Given G* = G^-1 it gives the reciprocal cell.
function cellFromMatrix(M) {
  const [a, b, c] = [0, 1, 2].map(i => Math.sqrt(M[i][i]));
  const angle = (i, j, p, q) => toDeg(Math.acos(Math.max(-1, Math.min(1, M[i][j] / (p * q)))));
  return { a, b, c, alpha: angle(1, 2, b, c), beta: angle(0, 2, a, c), gamma: angle(0, 1, a, b) };
}

// v^t M w for fractional vectors v and w.
function product(M, v, w) {
  return v.reduce((sum, vi, i) => sum + vi * M[i].reduce((s, mij, j) => s + mij * w[j], 0), 0);
}

// The cell, its volume (sqrt det G), and the reciprocal cell and its volume (1 / V).
function cellGeometry(cell) {
  const G = metricalMatrix(cell);
  const Gstar = inverse(G);
  const volume = Math.sqrt(determinant(G));
  return { cell, G, volume, Gstar, reciprocal: cellFromMatrix(Gstar), reciprocalVolume: 1 / volume };
}

// Each site's neighbours closer than `cutoff`: sites are the AMC file's atoms ({ label, x, y,
// z }), cellAtoms every atom of the unit cell (UnitCell.expandAtoms, coordinates in [0, 1)).
// The neighbouring cells looked through are those an atom closer than `cutoff` can be in:
// along axis i the fractional distance is at most cutoff * (a*, b* or c*), the reciprocal
// lengths being 1 / the spacing of the cell's faces. For a cell whose edges and face
// spacings are all longer than the cutoff, that's the cell itself and the 26 around it.
// Returns [{ site, neighbours: [{ label, distance, x, y, z }] }], neighbours nearest first.
function siteNeighbours(cell, sites, cellAtoms, cutoff = CUTOFF) {
  const { G, Gstar } = cellGeometry(cell);
  const reach = [0, 1, 2].map(i => cutoff * Math.sqrt(Gstar[i][i]));
  return sites.map(site => {
    const v = [site.x, site.y, site.z];
    const range = v.map((vi, i) => [Math.floor(vi - reach[i]) - 1, Math.ceil(vi + reach[i])]);
    const neighbours = [];
    for (const atom of cellAtoms) {
      const u = [atom.x, atom.y, atom.z];
      for (let tx = range[0][0]; tx <= range[0][1]; tx++) {
        for (let ty = range[1][0]; ty <= range[1][1]; ty++) {
          for (let tz = range[2][0]; tz <= range[2][1]; tz++) {
            const p = [u[0] + tx, u[1] + ty, u[2] + tz];
            const v1 = p.map((pi, i) => pi - v[i]);
            const d2 = product(G, v1, v1);
            if (d2 >= cutoff * cutoff || d2 < SAME_POSITION * SAME_POSITION) continue;
            neighbours.push({ label: atom.label, distance: Math.sqrt(d2), x: p[0], y: p[1], z: p[2] });
          }
        }
      }
    }
    neighbours.sort((m, n) => m.distance - n.distance || m.label.localeCompare(n.label));
    return { site, neighbours };
  });
}

// --- The report, as METRIC lays it out ---
// A value too small to show is written 0, not -0.000000.
const fixed = (v, places, width) => (Math.abs(v) < 0.5 * 10 ** -places ? 0 : v).toFixed(places).padStart(width);
const coord = v => fixed(v, 5, 12);

function matrixLines(name, M) {
  return [name, ...M.map(row => row.map(v => fixed(v, 6, 14)).join(''))];
}

// headerLines: the AMC file's header (name, authors, journal, title...); datasets: [{ cell
// (numbers), spaceGroup, sites, cellAtoms }]. Returns the report as text.
function report(headerLines, datasets, cutoff = CUTOFF) {
  const out = [...headerLines];
  datasets.forEach((dataset, i) => {
    const { cell, spaceGroup, sites, cellAtoms } = dataset;
    const geo = cellGeometry(cell);
    const r = geo.reciprocal;
    if (datasets.length > 1) out.push('', `Dataset ${i + 1}`);
    out.push(
      '',
      `Unit Cell Parameters = ${[cell.a, cell.b, cell.c].map(v => fixed(v, 4, 8)).join('')}${[cell.alpha, cell.beta, cell.gamma].map(v => fixed(v, 3, 8)).join('')}`,
      `Unit Cell Volume = ${fixed(geo.volume, 3, 10)}`,
      `Rcip Cell Parameters = ${[r.a, r.b, r.c].map(v => fixed(v, 6, 9)).join('')}${[r.alpha, r.beta, r.gamma].map(v => fixed(v, 3, 8)).join('')}`,
      `Rcip Cell Volume = ${fixed(geo.reciprocalVolume, 6, 10)}`,
      '',
      `Space Group: ${spaceGroup}`,
      '',
      ...matrixLines('Metrical matrix G (A^2), det G = V^2', geo.G),
      '',
      ...matrixLines('Reciprocal metrical matrix G* = G^-1 (A^-2)', geo.Gstar),
      '',
      `Atoms closer than ${cutoff} A to each site`,
    );
    for (const { site, neighbours } of siteNeighbours(cell, sites, cellAtoms, cutoff)) {
      out.push(
        '',
        `${' '.repeat(26)}Distance${' '.repeat(11)}Atomic coordinates`,
        `  ${site.label.padEnd(36)}${coord(site.x)}${coord(site.y)}${coord(site.z)}`,
        ...neighbours.map(n => `          ${n.label.padEnd(12)}${fixed(n.distance, 3, 9)}${' '.repeat(7)}${coord(n.x)}${coord(n.y)}${coord(n.z)}`),
      );
      if (!neighbours.length) out.push(`          (none closer than ${cutoff} A)`);
    }
  });
  return out.join('\n');
}

return { CUTOFF, SAME_POSITION, metricalMatrix, inverse, determinant, cellFromMatrix, cellGeometry, siteNeighbours, report };
})();

if (typeof module !== 'undefined') module.exports = Geometry;
