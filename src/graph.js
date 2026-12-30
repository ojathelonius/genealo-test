const unique = (values) => [...new Set(values)];

export function getComponents(model) {
  const adjacency = new Map(model.people.map((person) => [person.id, new Set()]));
  const connect = (firstId, secondId) => {
    if (!adjacency.has(firstId) || !adjacency.has(secondId) || firstId === secondId) return;
    adjacency.get(firstId).add(secondId);
    adjacency.get(secondId).add(firstId);
  };

  for (const union of model.unions) {
    for (const parentId of union.parentIds) {
      for (const childId of union.childIds) connect(parentId, childId);
    }
    for (let index = 0; index < union.parentIds.length; index += 1) {
      for (let otherIndex = index + 1; otherIndex < union.parentIds.length; otherIndex += 1) {
        connect(union.parentIds[index], union.parentIds[otherIndex]);
      }
    }
  }

  const visited = new Set();
  const components = [];

  for (const person of model.people) {
    if (visited.has(person.id)) continue;
    const component = [];
    const queue = [person.id];
    visited.add(person.id);

    while (queue.length > 0) {
      const id = queue.shift();
      component.push(id);
      for (const neighbor of adjacency.get(id) ?? []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }

    components.push(component.sort());
  }

  return components.sort((first, second) => {
    const firstPerson = model.people.find((person) => person.id === first[0]);
    const secondPerson = model.people.find((person) => person.id === second[0]);
    return (firstPerson?.name ?? first[0]).localeCompare(secondPerson?.name ?? second[0]);
  });
}

export function getParentEdges(model, excludedEdges = new Set()) {
  const edges = new Map();
  for (const union of model.unions) {
    for (const parentId of union.parentIds) {
      for (const childId of union.childIds) {
        if (parentId === childId) continue;
        const key = `${parentId}->${childId}`;
        if (excludedEdges.has(key) || edges.has(key)) continue;
        edges.set(key, { key, source: parentId, target: childId, unionId: union.id });
      }
    }
  }
  return [...edges.values()];
}

/** Return the minimum DFS back-edges that must be ignored to make parent links acyclic. */
export function findCycleEdges(model) {
  const adjacency = new Map(model.people.map((person) => [person.id, []]));
  for (const edge of getParentEdges(model)) {
    adjacency.get(edge.source)?.push(edge);
  }

  const state = new Map();
  const excluded = new Set();
  const cycles = [];

  const visit = (id) => {
    state.set(id, 1);
    for (const edge of adjacency.get(id) ?? []) {
      const nextState = state.get(edge.target) ?? 0;
      if (nextState === 1) {
        excluded.add(edge.key);
        cycles.push({ source: edge.source, target: edge.target });
      } else if (nextState === 0) {
        visit(edge.target);
      }
    }
    state.set(id, 2);
  };

  for (const person of model.people) {
    if (!state.has(person.id)) visit(person.id);
  }

  return { excluded, cycles };
}

export function getSubsetModel(model, componentIds) {
  const ids = new Set(componentIds);
  const people = model.people.filter((person) => ids.has(person.id));
  const unions = model.unions
    .map((union) => ({
      ...union,
      parentIds: union.parentIds.filter((id) => ids.has(id)),
      childIds: union.childIds.filter((id) => ids.has(id)),
    }))
    .filter((union) => union.parentIds.length > 0 || union.childIds.length > 0);

  return {
    ...model,
    people,
    unions,
    relationships: {
      parents: Object.fromEntries(people.map((person) => [
        person.id,
        (model.relationships.parents[person.id] ?? []).filter((id) => ids.has(id)),
      ])),
      children: Object.fromEntries(people.map((person) => [
        person.id,
        (model.relationships.children[person.id] ?? []).filter((id) => ids.has(id)),
      ])),
      spouses: Object.fromEntries(people.map((person) => [
        person.id,
        (model.relationships.spouses[person.id] ?? []).filter((id) => ids.has(id)),
      ])),
    },
  };
}

export function getRootCandidates(model) {
  const candidates = model.people
    .map((person) => {
      const parentCount = model.relationships.parents[person.id]?.length ?? 0;
      const childCount = model.relationships.children[person.id]?.length ?? 0;
      const spouseCount = model.relationships.spouses[person.id]?.length ?? 0;
      return {
        id: person.id,
        parentCount,
        score: childCount * 3 + spouseCount * 2 - parentCount,
        birthYear: person.birthYear ?? Number.POSITIVE_INFINITY,
        name: person.name,
      };
    })
    .sort((first, second) =>
      first.parentCount - second.parentCount ||
      second.score - first.score ||
      first.birthYear - second.birthYear ||
      first.name.localeCompare(second.name),
    );

  return unique([
    ...candidates.slice(0, 8).map((candidate) => candidate.id),
    ...candidates.slice().sort((first, second) => second.score - first.score).slice(0, 4).map((candidate) => candidate.id),
    model.people[0]?.id,
  ]).filter(Boolean);
}
