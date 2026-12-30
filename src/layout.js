import { calculateTree } from 'family-chart';
import { dagre } from 'd3-dag';
import {
  findCycleEdges,
  getComponents,
  getParentEdges,
  getRootCandidates,
  getSubsetModel,
} from './graph.js';

export const CARD_WIDTH = 144;
export const CARD_HEIGHT = 64;

const NODE_SEPARATION = 300;
const LEVEL_SEPARATION = 150;
const COMPONENT_PADDING = 40;
const COMPONENT_GAP = 90;
const clone = (value) => JSON.parse(JSON.stringify(value));
const finite = (value) => Number.isFinite(value);
const round = (value) => Math.round(value * 100) / 100;
const point = (x, y) => `${round(x)} ${round(y)}`;

function toFamilyChartData(model) {
  return model.people.map((person) => ({
    id: person.id,
    data: {
      'first name': person.firstName,
      'last name': person.lastName,
      name: person.name,
      birthday: person.birthDate,
      death: person.deathDate,
      birthYear: person.birthYear ?? '',
      lifespan: person.lifespan,
      gender: person.sex,
    },
    rels: {
      parents: [...(model.relationships.parents[person.id] ?? [])],
      spouses: [...(model.relationships.spouses[person.id] ?? [])],
      children: [...(model.relationships.children[person.id] ?? [])],
    },
  }));
}

function comparePeople(first, second) {
  const firstData = first.data ?? first;
  const secondData = second.data ?? second;
  const firstYear = Number(firstData.birthYear) || Number.POSITIVE_INFINITY;
  const secondYear = Number(secondData.birthYear) || Number.POSITIVE_INFINITY;
  return firstYear - secondYear || String(firstData.name).localeCompare(String(secondData.name));
}

/** Use family-chart only when its root-centric layout covers the component exactly once. */
function tryFamilyChartLayout(model) {
  const expectedIds = new Set(model.people.map((person) => person.id));

  for (const rootId of getRootCandidates(model)) {
    try {
      const result = calculateTree(clone(toFamilyChartData(model)), {
        main_id: rootId,
        node_separation: NODE_SEPARATION,
        level_separation: LEVEL_SEPARATION,
        single_parent_empty_card: false,
        show_siblings_of_main: true,
        sortChildrenFunction: comparePeople,
      });

      const layoutNodes = result.data;
      const ids = layoutNodes.map((node) => node.data?.id);
      const uniqueIds = new Set(ids);
      const hasEmptyCards = ids.some((id) => !id);
      const hasDuplicates = uniqueIds.size !== ids.length;
      const hasUnexpectedPeople = [...uniqueIds].some((id) => !expectedIds.has(id));
      const coversEveryone = expectedIds.size === uniqueIds.size &&
        [...expectedIds].every((id) => uniqueIds.has(id));
      const hasValidCoordinates = layoutNodes.every((node) => finite(node.x) && finite(node.y)) &&
        finite(result.dim?.width) && finite(result.dim?.height) &&
        finite(result.dim?.x_off) && finite(result.dim?.y_off);

      if (
        hasEmptyCards || hasDuplicates || hasUnexpectedPeople ||
        !coversEveryone || !hasValidCoordinates
      ) {
        continue;
      }

      const nodes = layoutNodes.map((node) => ({
        id: node.data.id,
        x: node.x + result.dim.x_off + COMPONENT_PADDING,
        y: node.y + result.dim.y_off + COMPONENT_PADDING,
      }));

      return {
        nodes,
        width: result.dim.width + COMPONENT_PADDING * 2,
        height: result.dim.height + COMPONENT_PADDING * 2,
        engine: 'family-chart',
      };
    } catch {
      // Try another root, then use the general graph layout below.
    }
  }

  return null;
}

function normalizePositions(people, positions) {
  const minX = Math.min(...positions.map((position) => position.x - CARD_WIDTH / 2));
  const maxX = Math.max(...positions.map((position) => position.x + CARD_WIDTH / 2));
  const minY = Math.min(...positions.map((position) => position.y - CARD_HEIGHT / 2));
  const maxY = Math.max(...positions.map((position) => position.y + CARD_HEIGHT / 2));
  const offsetX = COMPONENT_PADDING - minX;
  const offsetY = COMPONENT_PADDING - minY;

  return {
    nodes: people.map((person, index) => ({
      id: person.id,
      x: positions[index].x + offsetX,
      y: positions[index].y + offsetY,
    })),
    width: maxX - minX + COMPONENT_PADDING * 2,
    height: maxY - minY + COMPONENT_PADDING * 2,
  };
}

function layoutWithDagre(model, excludedEdges) {
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({
    rankdir: 'TB',
    nodesep: 42,
    ranksep: 82,
    quality: model.people.length > 120 ? 'fast' : 'medium',
  });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const person of model.people) {
    graph.setNode(person.id, { width: CARD_WIDTH, height: CARD_HEIGHT });
  }
  for (const edge of getParentEdges(model, excludedEdges)) {
    graph.setEdge(edge.source, edge.target);
  }

  dagre.layout(graph);
  const positions = model.people.map((person) => {
    const position = graph.node(person.id);
    return { x: position.x, y: position.y };
  });

  return {
    ...normalizePositions(model.people, positions),
    engine: 'd3-dag',
  };
}

/** A deterministic last resort if a third-party layout rejects an unusual graph. */
function layoutWithSimpleLayers(model, excludedEdges) {
  const edges = getParentEdges(model, excludedEdges);
  const indegree = new Map(model.people.map((person) => [person.id, 0]));
  const adjacency = new Map(model.people.map((person) => [person.id, []]));
  const ranks = new Map(model.people.map((person) => [person.id, 0]));

  for (const edge of edges) {
    adjacency.get(edge.source).push(edge.target);
    indegree.set(edge.target, indegree.get(edge.target) + 1);
  }

  const queue = model.people.filter((person) => indegree.get(person.id) === 0).map((person) => person.id);
  let visited = 0;
  while (queue.length > 0) {
    const id = queue.shift();
    visited += 1;
    for (const target of adjacency.get(id)) {
      ranks.set(target, Math.max(ranks.get(target), ranks.get(id) + 1));
      indegree.set(target, indegree.get(target) - 1);
      if (indegree.get(target) === 0) queue.push(target);
    }
  }

  const layers = new Map();
  for (const person of model.people) {
    const rank = visited === model.people.length ? ranks.get(person.id) : 0;
    if (!layers.has(rank)) layers.set(rank, []);
    layers.get(rank).push(person);
  }

  const positions = [];
  const people = [...model.people];
  for (const [rank, layer] of [...layers.entries()].sort((a, b) => a[0] - b[0])) {
    layer.sort((first, second) =>
      (first.birthYear ?? Number.POSITIVE_INFINITY) - (second.birthYear ?? Number.POSITIVE_INFINITY) ||
      first.name.localeCompare(second.name),
    );
    layer.forEach((person, index) => {
      const personIndex = people.findIndex((candidate) => candidate.id === person.id);
      positions[personIndex] = {
        x: COMPONENT_PADDING + CARD_WIDTH / 2 + index * (CARD_WIDTH + 42),
        y: COMPONENT_PADDING + CARD_HEIGHT / 2 + rank * (CARD_HEIGHT + 92),
      };
    });
  }

  return {
    ...normalizePositions(people, positions),
    engine: 'simple-layers',
  };
}

function layoutComponent(model) {
  const cycles = findCycleEdges(model);
  let layout = cycles.excluded.size === 0 ? tryFamilyChartLayout(model) : null;
  const warnings = [];

  if (cycles.cycles.length > 0) {
    warnings.push({
      code: 'relationship-cycle',
      message: `A parent/child cycle was detected near ${cycles.cycles[0].source} → ${cycles.cycles[0].target}; cyclic links were omitted from the layout.`,
    });
  }

  if (!layout) {
    try {
      layout = layoutWithDagre(model, cycles.excluded);
    } catch {
      layout = layoutWithSimpleLayers(model, cycles.excluded);
      warnings.push({
        code: 'simple-layout',
        message: 'A simplified layered layout was used for one family group; all people are still shown.',
      });
    }

    if (layout.engine === 'd3-dag' && cycles.excluded.size === 0) {
      warnings.push({
        code: 'fallback-layout',
        message: `A simplified graph layout was used for the group containing ${model.people[0]?.name ?? 'a family'}; all people are still shown.`,
      });
    }
  }

  return { ...layout, warnings };
}

function packComponents(layouts) {
  const totalArea = layouts.reduce((sum, layout) => sum + layout.width * layout.height, 0);
  const targetRowWidth = Math.max(1200, Math.ceil(Math.sqrt(totalArea * 1.5)));
  const placed = [];
  let x = 0;
  let y = 0;
  let rowWidth = 0;
  let rowHeight = 0;
  let maxWidth = 0;

  for (const layout of layouts) {
    if (rowWidth > 0 && rowWidth + layout.width > targetRowWidth) {
      y += rowHeight + COMPONENT_GAP;
      x = 0;
      rowWidth = 0;
      rowHeight = 0;
    }

    placed.push({ ...layout, offsetX: x, offsetY: y });
    x += layout.width + COMPONENT_GAP;
    rowWidth = x - COMPONENT_GAP;
    rowHeight = Math.max(rowHeight, layout.height);
    maxWidth = Math.max(maxWidth, rowWidth);
  }

  return {
    layouts: placed,
    width: maxWidth,
    height: layouts.length > 0 ? y + rowHeight : 0,
  };
}

function straightPath(points) {
  const clean = points.filter((current, index) =>
    index === 0 || current.x !== points[index - 1].x || current.y !== points[index - 1].y,
  );
  if (clean.length < 2) return '';
  return clean.map((current, index) =>
    `${index === 0 ? 'M' : 'L'} ${point(current.x, current.y)}`,
  ).join(' ');
}

function spousePath(first, second) {
  const dx = second.x - first.x;
  const dy = second.y - first.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 1) return '';

  const start = {
    x: first.x + (dx / distance) * (CARD_WIDTH / 2),
    y: first.y + (dy / distance) * (CARD_HEIGHT / 2),
  };
  const end = {
    x: second.x - (dx / distance) * (CARD_WIDTH / 2),
    y: second.y - (dy / distance) * (CARD_HEIGHT / 2),
  };
  if (Math.abs(start.y - end.y) < 0.001) {
    return `M ${point(start.x, start.y)} L ${point(end.x, end.y)}`;
  }

  const middleX = (start.x + end.x) / 2;
  return straightPath([
    start,
    { x: middleX, y: start.y },
    { x: middleX, y: end.y },
    end,
  ]);
}

function familyPath(union, nodeById) {
  const parents = union.parentIds.map((id) => nodeById.get(id)).filter(Boolean);
  const children = union.childIds.map((id) => nodeById.get(id)).filter(Boolean);
  if (parents.length === 0 || children.length === 0) return '';

  const parentBottom = parents.reduce(
    (maximum, parent) => Math.max(maximum, parent.y + CARD_HEIGHT / 2),
    Number.NEGATIVE_INFINITY,
  );
  const childTop = children.reduce(
    (minimum, child) => Math.min(minimum, child.y - CARD_HEIGHT / 2),
    Number.POSITIVE_INFINITY,
  );
  const junction = {
    x: parents.reduce((sum, parent) => sum + parent.x, 0) / parents.length,
    y: parentBottom + 24,
  };
  const availableGap = childTop - junction.y;
  const busY = junction.y + (availableGap > 48 ? availableGap / 2 : 28);
  const segments = [];

  for (const parent of parents) {
    for (const child of children) {
      segments.push(straightPath([
        { x: parent.x, y: parent.y + CARD_HEIGHT / 2 },
        { x: parent.x, y: junction.y },
        junction,
        { x: junction.x, y: busY },
        { x: child.x, y: busY },
        { x: child.x, y: child.y - CARD_HEIGHT / 2 },
      ]));
    }
  }

  return segments.join(' ');
}

function buildLinks(model, nodeById) {
  const links = [];
  const seen = new Set();

  for (const union of model.unions) {
    const parents = union.parentIds.map((id) => nodeById.get(id)).filter(Boolean);
    const children = union.childIds.map((id) => nodeById.get(id)).filter(Boolean);

    for (let index = 0; index < parents.length; index += 1) {
      for (let otherIndex = index + 1; otherIndex < parents.length; otherIndex += 1) {
        const first = parents[index];
        const second = parents[otherIndex];
        const key = `spouse:${[first.id, second.id].sort().join(':')}`;
        if (seen.has(key)) continue;
        const path = spousePath(first, second);
        if (!path) continue;
        seen.add(key);
        links.push({ id: key, type: 'spouse', path, unionId: union.id });
      }
    }

    const path = familyPath(union, nodeById);
    if (path) {
      const key = `family:${union.id}`;
      links.push({
        id: key,
        type: 'family',
        path,
        unionId: union.id,
        parentIds: parents.map((parent) => parent.id),
        childIds: children.map((child) => child.id),
      });
    }
  }

  return links;
}

export function layoutModel(model) {
  const components = getComponents(model);
  const laidOut = components.map((componentIds) =>
    layoutComponent(getSubsetModel(model, componentIds)),
  );
  const packed = packComponents(laidOut);
  const personById = new Map(model.people.map((person) => [person.id, person]));
  const nodes = [];
  const componentMetadata = [];
  const warnings = [];
  let familyChartGroups = 0;
  let fallbackGroups = 0;

  packed.layouts.forEach((layout, index) => {
    if (layout.engine === 'family-chart') familyChartGroups += 1;
    else fallbackGroups += 1;
    warnings.push(...layout.warnings);

    for (const node of layout.nodes) {
      nodes.push({
        ...node,
        x: node.x + layout.offsetX,
        y: node.y + layout.offsetY,
        person: personById.get(node.id),
        componentIndex: index,
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
      });
    }

    componentMetadata.push({
      index,
      x: layout.offsetX,
      y: layout.offsetY,
      width: layout.width,
      height: layout.height,
      label: `Family group ${index + 1}`,
    });
  });

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const links = buildLinks(model, nodeById);

  return {
    nodes,
    links,
    components: componentMetadata,
    width: packed.width,
    height: packed.height,
    warnings,
    stats: {
      people: nodes.length,
      groups: components.length,
      familyChartGroups,
      fallbackGroups,
    },
  };
}
