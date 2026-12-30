import { parse } from 'parse-gedcom';

export class GedcomError extends Error {
  constructor(message, cause) {
    super(message, { cause });
    this.name = 'GedcomError';
  }
}

const cleanId = (value) => String(value ?? '').replaceAll('@', '').trim();
const childrenOfType = (node, type) =>
  (node?.children ?? []).filter((child) => child.type === type);
const firstChild = (node, type) => childrenOfType(node, type)[0];
const childValue = (node, type) => firstChild(node, type)?.value?.trim() ?? '';
const pointerValues = (node, type) =>
  childrenOfType(node, type)
    .map((child) => cleanId(child.data?.pointer ?? child.value))
    .filter(Boolean);
const unique = (values) => [...new Set(values)];

function warning(code, message) {
  return { code, message };
}

function extractYear(value) {
  const match = String(value ?? '').match(/\b(\d{3,4})\b/);
  return match ? Number(match[1]) : null;
}

function eventDate(record, eventType) {
  return childValue(firstChild(record, eventType), 'DATE');
}

function formatLifespan(birthDate, deathDate) {
  const birthYear = extractYear(birthDate);
  const deathYear = extractYear(deathDate);

  if (birthYear && deathYear) return `${birthYear}–${deathYear}`;
  if (birthYear) return `b. ${birthYear}`;
  if (deathYear) return `d. ${deathYear}`;
  if (birthDate && deathDate) return `${birthDate} – ${deathDate}`;
  return birthDate || deathDate || '';
}

function parseName(record) {
  const nameNode = firstChild(record, 'NAME');
  const rawName = nameNode?.value?.trim() ?? '';
  const slashName = rawName.match(/^(.*?)\s*\/([^/]*)\/\s*(.*)$/);

  let firstName = slashName ? slashName[1].trim() : rawName;
  let lastName = slashName ? slashName[2].trim() : '';
  const suffix = slashName ? slashName[3].trim() : '';

  firstName = childValue(nameNode, 'GIVN') || firstName;
  lastName = childValue(nameNode, 'SURN') || lastName;

  const displayParts = [firstName, lastName, suffix].filter(Boolean);
  const name = displayParts.join(' ').replace(/\s+/g, ' ').trim() || 'Unnamed person';

  return { name, firstName: firstName || name, lastName };
}

function validateHeader(records) {
  const warnings = [];
  const header = records.find((record) => record.type === 'HEAD');
  const version = childValue(firstChild(header, 'GEDC'), 'VERS');
  const encoding = childValue(header, 'CHAR');

  if (version && version !== '5.5.1') {
    throw new GedcomError(
      `Unsupported GEDCOM version “${version}”. Genealo currently supports GEDCOM 5.5.1.`,
    );
  }

  if (encoding && !['UTF-8', 'UTF8'].includes(encoding.toUpperCase())) {
    throw new GedcomError(
      `Unsupported character encoding “${encoding}”. Please export the file as GEDCOM 5.5.1 with UTF-8 encoding.`,
    );
  }

  if (!version) {
    warnings.push(
      warning('missing-version', 'The GEDCOM version is not declared; the file was read as GEDCOM 5.5.1.'),
    );
  }
  if (!encoding) {
    warnings.push(
      warning('missing-encoding', 'The character encoding is not declared; the file was read as UTF-8.'),
    );
  }

  return warnings;
}

function addUnique(map, key, value) {
  if (!map.has(key)) map.set(key, []);
  const values = map.get(key);
  if (!values.includes(value)) values.push(value);
}

function buildRelationships(people, unions) {
  const parents = new Map(people.map((person) => [person.id, []]));
  const children = new Map(people.map((person) => [person.id, []]));
  const spouses = new Map(people.map((person) => [person.id, []]));

  for (const union of unions) {
    for (const childId of union.childIds) {
      for (const parentId of union.parentIds) {
        if (childId === parentId) continue;
        addUnique(parents, childId, parentId);
        addUnique(children, parentId, childId);
      }
    }

    for (let index = 0; index < union.parentIds.length; index += 1) {
      for (let otherIndex = index + 1; otherIndex < union.parentIds.length; otherIndex += 1) {
        const firstId = union.parentIds[index];
        const secondId = union.parentIds[otherIndex];
        addUnique(spouses, firstId, secondId);
        addUnique(spouses, secondId, firstId);
      }
    }
  }

  const serialize = (map) => Object.fromEntries(
    [...map.entries()].map(([id, values]) => [id, [...values].sort()]),
  );

  return {
    parents: serialize(parents),
    children: serialize(children),
    spouses: serialize(spouses),
  };
}

/**
 * Parse and normalize the GEDCOM 5.5.1 subset used by the viewer.
 * Unsupported people are omitted explicitly and reported in `skipped`.
 */
export function parseGedcom(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new GedcomError('The selected file is empty.');
  }

  let ast;
  try {
    ast = parse(input.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new GedcomError(`Could not parse this GEDCOM file: ${error.message}`, error);
  }

  const records = ast.children ?? [];
  const warnings = validateHeader(records);
  const individualRecords = records.filter((record) => record.type === 'INDI');
  const familyRecords = records.filter((record) => record.type === 'FAM');

  if (individualRecords.length === 0) {
    throw new GedcomError('No individual (INDI) records were found in this file.');
  }

  const people = [];
  const peopleById = new Map();
  const individualIds = new Set();
  const skipped = [];
  const skippedIds = new Set();

  for (const record of individualRecords) {
    const id = cleanId(record.data?.xref_id);
    const parsedName = parseName(record);

    if (!id) {
      skipped.push({ id: '', name: parsedName.name, reason: 'missing individual record ID' });
      warnings.push(warning('missing-person-id', `Skipped ${parsedName.name}: missing individual record ID.`));
      continue;
    }

    if (individualIds.has(id)) {
      skipped.push({ id, name: parsedName.name, reason: 'duplicate individual record ID' });
      warnings.push(warning('duplicate-person-id', `Skipped duplicate individual record ${id}.`));
      continue;
    }
    individualIds.add(id);

    const sex = childValue(record, 'SEX').toUpperCase();
    if (sex !== 'M' && sex !== 'F') {
      const reason = `unsupported sex value “${sex || 'blank'}” (M or F is required)`;
      skipped.push({ id, name: parsedName.name, reason });
      skippedIds.add(id);
      continue;
    }

    const birthDate = eventDate(record, 'BIRT');
    const deathDate = eventDate(record, 'DEAT');
    const person = {
      id,
      ...parsedName,
      sex,
      birthDate,
      deathDate,
      birthYear: extractYear(birthDate),
      deathYear: extractYear(deathDate),
      lifespan: formatLifespan(birthDate, deathDate),
      familyChildIds: pointerValues(record, 'FAMC'),
      familySpouseIds: pointerValues(record, 'FAMS'),
    };

    people.push(person);
    peopleById.set(id, person);
  }

  for (const person of skipped) {
    if (person.reason.startsWith('unsupported sex')) {
      warnings.push(
        warning('unsupported-sex', `Skipped ${person.name} (${person.id || 'no ID'}): ${person.reason}.`),
      );
    }
  }

  const unions = [];
  const familyIds = new Set();

  familyRecords.forEach((record, familyIndex) => {
    const id = cleanId(record.data?.xref_id) || `FAM-${familyIndex + 1}`;
    if (familyIds.has(id)) {
      warnings.push(warning('duplicate-family-id', `Skipped duplicate family record ${id}.`));
      return;
    }
    familyIds.add(id);

    const referencedParentIds = unique([
      ...pointerValues(record, 'HUSB'),
      ...pointerValues(record, 'WIFE'),
    ]);
    const referencedChildIds = unique(pointerValues(record, 'CHIL'));

    for (const person of people) {
      if (person.familySpouseIds.includes(id) && !referencedParentIds.includes(person.id)) {
        referencedParentIds.push(person.id);
      }
      if (person.familyChildIds.includes(id) && !referencedChildIds.includes(person.id)) {
        referencedChildIds.push(person.id);
      }
    }

    const resolveReferences = (ids, kind) => ids.filter((referencedId) => {
      if (peopleById.has(referencedId)) return true;
      if (!individualIds.has(referencedId) && !skippedIds.has(referencedId)) {
        warnings.push(
          warning(
            'missing-reference',
            `Family ${id} references missing ${kind} ${referencedId}; that link was omitted.`,
          ),
        );
      }
      return false;
    });

    const parentIds = unique(resolveReferences(referencedParentIds, 'parent'));
    const resolvedChildIds = unique(resolveReferences(referencedChildIds, 'child'));
    const selfLinkedIds = resolvedChildIds.filter((childId) => parentIds.includes(childId));
    for (const personId of selfLinkedIds) {
      warnings.push(
        warning('self-relationship', `Family ${id} lists ${personId} as both parent and child; that parent/child link was omitted.`),
      );
    }
    const childIds = resolvedChildIds;

    if (parentIds.length > 2) {
      warnings.push(
        warning(
          'complex-family',
          `Family ${id} has ${parentIds.length} parents; a simplified graph layout may be used.`,
        ),
      );
    }
    if (childIds.length > 0 && parentIds.length === 0) {
      warnings.push(
        warning('parentless-family', `Family ${id} has children but no valid parents; those parent links were omitted.`),
      );
    }

    if (parentIds.length > 0 || childIds.length > 0) {
      unions.push({
        id,
        parentIds,
        childIds,
        marriageDate: eventDate(record, 'MARR'),
        marriageYear: extractYear(eventDate(record, 'MARR')),
      });
    }
  });

  for (const person of people) {
    for (const familyId of [...person.familyChildIds, ...person.familySpouseIds]) {
      if (!familyIds.has(familyId)) {
        warnings.push(
          warning(
            'missing-family-reference',
            `${person.name} references missing family ${familyId}; that link was omitted.`,
          ),
        );
      }
    }
  }

  const relationships = buildRelationships(people, unions);

  return {
    people,
    unions,
    relationships,
    warnings,
    skipped,
    stats: {
      totalIndividuals: individualRecords.length,
      displayedPeople: people.length,
      skippedPeople: skipped.length,
      families: unions.length,
    },
  };
}
