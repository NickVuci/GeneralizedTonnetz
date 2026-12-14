// Match the renderer's visibility rules. A direct hit at a centre beats a
// foreground disc that merely overlaps it. Keep alternatives for depth picking.
//
// 3D nodes carry their own drawn radius and a `pickable` flag from the scene,
// so a note faded out near the camera or on a faint plane never intercepts a
// tap meant for the notes behind it. `slack` widens the 3D target.
export function pickNodes(scene, x, y, radius, minimum = 8, slack = 1) {
  const is3d = scene.dims === 3;
  const hits = [];
  for (const node of scene.nodes) {
    if (node.hidden) continue;
    if (is3d && !node.pickable) continue;
    const off = is3d && !!node.off;
    // a note shrunk to a dot keeps the target size of its full circle
    const r = is3d ? (node.fullR ?? node.r) * slack : radius * (node.scale ?? 1);
    const distance = Math.hypot(node.x - x, node.y - y);
    if (distance > Math.max(minimum, r)) continue;
    hits.push({ node, distance, rank: (distance > 3 ? 2 : 0) + Number(off) });
  }
  return hits.sort((a, b) => a.rank - b.rank || a.distance - b.distance || a.node.depth - b.node.depth)
    .map(hit => hit.node);
}
