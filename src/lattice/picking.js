// Match the renderer's visibility rules. A direct hit at a centre beats a
// foreground disc that merely overlaps it. Keep alternatives for depth picking.
export function pickNodes(scene, x, y, radius, minimum = 8) {
  const focus = scene.layerMode === 'focus';
  const hits = [];
  for (const node of scene.nodes) {
    if (focus && Math.abs(node.layer) >= 2) continue;
    if (node.scale > 2.1) continue; // (nearly) faded away as the camera passes it
    if (scene.scale.keys && scene.display === 'hide' && !node.inScale && !node.isUnison) continue;
    if (scene.commas?.enabled && scene.commas.hideOthers && !node.isComma && !node.isUnison) continue;
    const off = focus && node.layer !== 0;
    const r = radius * (scene.dims === 3 ? Math.sqrt(node.scale) : node.scale) * (off ? 0.42 : 1);
    const distance = Math.hypot(node.x - x, node.y - y);
    if (distance > Math.max(minimum, r)) continue;
    hits.push({ node, distance, rank: (distance > 3 ? 2 : 0) + Number(off) });
  }
  return hits.sort((a,b) => a.rank - b.rank || a.distance - b.distance || a.node.depth - b.node.depth)
    .map(hit => hit.node);
}
