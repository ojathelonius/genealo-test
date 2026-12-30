import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGedcom } from '../src/gedcom.js';
import { findCycleEdges, getComponents } from '../src/graph.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const demo = read('../public/demo.ged');
const fixture = (name) => read(`./fixtures/${name}`);

describe('GEDCOM normalization', () => {
  it('parses the demo and builds symmetric relationships', () => {
    const model = parseGedcom(demo);

    expect(model.stats).toEqual({
      totalIndividuals: 29,
      displayedPeople: 29,
      skippedPeople: 0,
      families: 11,
    });
    expect(model.warnings).toEqual([]);
    expect(model.people[0]).toMatchObject({
      id: 'I1',
      name: 'George Bennett',
      firstName: 'George',
      lastName: 'Bennett',
      sex: 'M',
      birthYear: 1912,
      deathYear: 1988,
      lifespan: '1912–1988',
    });
    expect(model.relationships.parents.I7).toEqual(['I3', 'I5']);
    expect(model.relationships.children.I3).toEqual(['I7', 'I8']);
    expect(model.relationships.spouses.I7).toEqual(['I11', 'I12']);
    expect(model.relationships.parents.I15).toEqual(['I12', 'I7']);

    for (const person of model.people) {
      for (const parentId of model.relationships.parents[person.id]) {
        expect(model.relationships.children[parentId]).toContain(person.id);
      }
      for (const childId of model.relationships.children[person.id]) {
        expect(model.relationships.parents[childId]).toContain(person.id);
      }
      for (const spouseId of model.relationships.spouses[person.id]) {
        expect(model.relationships.spouses[spouseId]).toContain(person.id);
      }
    }
  });

  it('skips unsupported sex values explicitly and removes only those people', () => {
    const model = parseGedcom(fixture('unsupported-sex.ged'));

    expect(model.stats.displayedPeople).toBe(3);
    expect(model.stats.skippedPeople).toBe(1);
    expect(model.skipped[0]).toMatchObject({ id: 'I3', name: 'Alex Example' });
    expect(model.warnings.some((item) => item.code === 'unsupported-sex')).toBe(true);
    expect(model.people.some((person) => person.id === 'I3')).toBe(false);
    expect(model.relationships.parents.I4).toEqual(['I1', 'I2']);
  });

  it('rejects unsupported GEDCOM versions and encodings', () => {
    expect(() => parseGedcom(demo.replace('2 VERS 5.5.1', '2 VERS 7.0')))
      .toThrow(/Unsupported GEDCOM version/);
    expect(() => parseGedcom(demo.replace('2 VERS 5.5.1', '2 VERS 5.5')))
      .toThrow(/Unsupported GEDCOM version/);
    expect(() => parseGedcom(demo.replace('1 CHAR UTF-8', '1 CHAR ANSEL')))
      .toThrow(/Unsupported character encoding/);
  });

  it('warns about missing declarations but reads them as 5.5.1 UTF-8', () => {
    const withoutDeclarations = demo
      .replace(/2 VERS 5\.5\.1\r?\n/, '')
      .replace(/1 CHAR UTF-8\r?\n/, '');
    const model = parseGedcom(withoutDeclarations);
    expect(model.warnings.map((item) => item.code)).toEqual(
      expect.arrayContaining(['missing-version', 'missing-encoding']),
    );
  });

  it('reports missing references without dropping valid people', () => {
    const model = parseGedcom(demo.replace('1 CHIL @I9@', '1 CHIL @I99@'));
    expect(model.stats.displayedPeople).toBe(29);
    expect(model.warnings.some((item) => item.code === 'missing-reference')).toBe(true);
    expect(model.relationships.children.I6).toContain('I9');
    expect(model.relationships.children.I6).not.toContain('I99');
  });

  it('reports and omits self-parent links', () => {
    const model = parseGedcom(`0 HEAD
1 GEDC
2 VERS 5.5.1
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Self /Parent/
1 SEX M
0 @F1@ FAM
1 HUSB @I1@
1 CHIL @I1@
0 TRLR`);
    expect(model.warnings.some((item) => item.code === 'self-relationship')).toBe(true);
    expect(model.relationships.parents.I1).toEqual([]);
    expect(model.relationships.children.I1).toEqual([]);
  });

  it('keeps valid non-self edges in a mixed self-reference family', () => {
    const model = parseGedcom(`0 HEAD
1 GEDC
2 VERS 5.5.1
1 CHAR UTF-8
0 @I1@ INDI
1 NAME Parent /One/
1 SEX M
0 @I2@ INDI
1 NAME Parent /Two/
1 SEX F
0 @I3@ INDI
1 NAME Child /Three/
1 SEX M
0 @F1@ FAM
1 HUSB @I1@
1 WIFE @I2@
1 CHIL @I1@
1 CHIL @I3@
0 TRLR`);
    expect(model.warnings.some((item) => item.code === 'self-relationship')).toBe(true);
    expect(model.relationships.parents.I1).toEqual(['I2']);
    expect(model.relationships.children.I1).toEqual(['I3']);
    expect(model.relationships.children.I2).toEqual(['I1', 'I3']);
    expect(model.relationships.parents.I3).toEqual(['I1', 'I2']);
  });

  it('rejects empty files and files without individuals', () => {
    expect(() => parseGedcom('')).toThrow(/empty/);
    expect(() => parseGedcom('0 HEAD\n1 CHAR UTF-8\n0 TRLR')).toThrow(/No individual/);
  });
});

describe('graph analysis', () => {
  it('finds disconnected groups including isolated people', () => {
    const model = parseGedcom(fixture('disconnected.ged'));
    const components = getComponents(model);
    expect(components).toHaveLength(3);
    expect(components.map((component) => component.length).sort()).toEqual([1, 2, 3]);
  });

  it('detects parent-child cycles', () => {
    const model = parseGedcom(fixture('cycle.ged'));
    const result = findCycleEdges(model);
    expect(result.excluded.size).toBeGreaterThan(0);
    expect(result.cycles.length).toBeGreaterThan(0);
  });
});
