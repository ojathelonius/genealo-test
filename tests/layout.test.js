import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGedcom } from '../src/gedcom.js';
import { CARD_HEIGHT, CARD_WIDTH, layoutModel } from '../src/layout.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const demo = read('../public/demo.ged');
const fixture = (name) => read(`./fixtures/${name}`);

function expectValidLayout(layout, expectedPeople) {
  expect(layout.nodes).toHaveLength(expectedPeople);
  expect(new Set(layout.nodes.map((node) => node.id)).size).toBe(expectedPeople);
  expect(layout.width).toBeGreaterThan(0);
  expect(layout.height).toBeGreaterThan(0);

  for (const node of layout.nodes) {
    expect(Number.isFinite(node.x)).toBe(true);
    expect(Number.isFinite(node.y)).toBe(true);
    expect(node.x - CARD_WIDTH / 2).toBeGreaterThanOrEqual(0);
    expect(node.y - CARD_HEIGHT / 2).toBeGreaterThanOrEqual(0);
    expect(node.x + CARD_WIDTH / 2).toBeLessThanOrEqual(layout.width);
    expect(node.y + CARD_HEIGHT / 2).toBeLessThanOrEqual(layout.height);
  }

  for (let firstIndex = 0; firstIndex < layout.nodes.length; firstIndex += 1) {
    for (let secondIndex = firstIndex + 1; secondIndex < layout.nodes.length; secondIndex += 1) {
      const first = layout.nodes[firstIndex];
      const second = layout.nodes[secondIndex];
      const overlapX = Math.min(first.x + CARD_WIDTH / 2, second.x + CARD_WIDTH / 2) -
        Math.max(first.x - CARD_WIDTH / 2, second.x - CARD_WIDTH / 2);
      const overlapY = Math.min(first.y + CARD_HEIGHT / 2, second.y + CARD_HEIGHT / 2) -
        Math.max(first.y - CARD_HEIGHT / 2, second.y - CARD_HEIGHT / 2);
      expect({ first: first.id, second: second.id, overlapX, overlapY }).toMatchObject({
        overlapX: expect.any(Number),
        overlapY: expect.any(Number),
      });
      expect(overlapX <= 0 || overlapY <= 0, `${first.id} overlaps ${second.id}`).toBe(true);
    }
  }
}

describe('whole-file layout', () => {
  it('lays out every realistic demo person once with the specialized engine', () => {
    const layout = layoutModel(parseGedcom(demo));
    expectValidLayout(layout, 29);
    expect(layout.stats).toMatchObject({
      people: 29,
      groups: 1,
      familyChartGroups: 1,
      fallbackGroups: 0,
    });
    expect(layout.warnings).toEqual([]);
    expect(layout.links.length).toBeGreaterThan(0);
    expect(layout.links.every((link) => !link.path.includes(' C '))).toBe(true);
    expect(layout.links.every((link) => !link.path.includes(' Q '))).toBe(true);
    expect(layout.links.every((link) => link.path.includes(' L '))).toBe(true);
  });

  it('composes disconnected groups without omitting isolated people', () => {
    const layout = layoutModel(parseGedcom(fixture('disconnected.ged')));
    expectValidLayout(layout, 6);
    expect(layout.stats.groups).toBe(3);
    expect(layout.components).toHaveLength(3);
    expect(layout.nodes.some((node) => node.id === 'I4')).toBe(true);
    for (const link of layout.links.filter((item) => item.type === 'spouse')) {
      expect(link.path).not.toContain(' Q ');
    }
  });

  it('uses the DAG fallback when family-chart cannot cover extended relatives', () => {
    const layout = layoutModel(parseGedcom(fixture('extended.ged')));
    expectValidLayout(layout, 9);
    expect(layout.stats.fallbackGroups).toBe(1);
    expect(layout.warnings.some((item) => item.code === 'fallback-layout')).toBe(true);
  });

  it('keeps every person and warns when parent links contain a cycle', () => {
    const layout = layoutModel(parseGedcom(fixture('cycle.ged')));
    expectValidLayout(layout, 3);
    expect(layout.warnings.some((item) => item.code === 'relationship-cycle')).toBe(true);
  });

  it('renders only displayable people after unsupported records are skipped', () => {
    const model = parseGedcom(fixture('unsupported-sex.ged'));
    const layout = layoutModel(model);
    expectValidLayout(layout, 3);
    expect(layout.nodes.some((node) => node.id === 'I3')).toBe(false);
    expect(model.warnings.some((item) => item.code === 'unsupported-sex')).toBe(true);
  });

  it('handles a file where every individual is skipped', () => {
    const input = fixture('unsupported-sex.ged')
      .replaceAll('1 SEX M', '1 SEX U')
      .replaceAll('1 SEX F', '1 SEX U');
    const model = parseGedcom(input);
    const layout = layoutModel(model);
    expect(model.people).toHaveLength(0);
    expect(layout.nodes).toHaveLength(0);
    expect(layout.links).toHaveLength(0);
    expect(layout.width).toBe(0);
    expect(layout.height).toBe(0);
  });
});
