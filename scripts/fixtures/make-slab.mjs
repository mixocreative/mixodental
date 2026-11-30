// Writes scripts/fixtures/slab-on-edge.stl: a 6 x 20 x 40 mm slab standing on its thin 6 x 40 edge, its big 40 x 20
// faces pointing along X, every face split into strips so the big face is many triangles of one flat region. The walk's
// "Lay flat" check drops it and expects it laid on a big face, 6 mm tall. Run: node scripts/fixtures/make-slab.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [hx, hy, hz, n] = [3, 10, 20, 6];
const faces = [
  [[hx, -hy, -hz], [0, 2 * hy, 0], [0, 0, 2 * hz]], [[-hx, -hy, hz], [0, 2 * hy, 0], [0, 0, -2 * hz]],
  [[-hx, hy, -hz], [0, 0, 2 * hz], [2 * hx, 0, 0]], [[-hx, -hy, hz], [0, 0, -2 * hz], [2 * hx, 0, 0]],
  [[-hx, -hy, hz], [2 * hx, 0, 0], [0, 2 * hy, 0]], [[hx, -hy, -hz], [-2 * hx, 0, 0], [0, 2 * hy, 0]],
];
let text = 'solid slab-on-edge\n';
const triangle = (...corners) => {
  text += `facet normal 0 0 0\nouter loop\n${corners.map((p) => `vertex ${p.join(' ')}`).join('\n')}\nendloop\nendfacet\n`;
};
for (const [o, u, v] of faces) {
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      const at = (a, b) => [0, 1, 2].map((k) => o[k] + u[k] * a + v[k] * b);
      const [p00, p10, p11, p01] = [at(i / n, j / n), at((i + 1) / n, j / n), at((i + 1) / n, (j + 1) / n), at(i / n, (j + 1) / n)];
      triangle(p00, p10, p11);
      triangle(p00, p11, p01);
    }
  }
}
text += 'endsolid slab-on-edge\n';
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'slab-on-edge.stl'), text);
