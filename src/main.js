import './styles.css';
import { GedcomError, parseGedcom } from './gedcom.js';
import { decodeUtf8 } from './encoding.js';
import { layoutModel } from './layout.js';
import { createViewer } from './viewer.js';

const byId = (id) => document.getElementById(id);
const app = byId('app');
const treeContainer = byId('tree-container');
const fileInput = byId('file-input');
const fileStatus = byId('file-status');
const messageRegion = byId('message-region');
const errorRegion = byId('error-region');
const loading = byId('loading');
const emptyState = byId('empty-state');
const emptyTitle = byId('empty-title');
const emptyDescription = byId('empty-description');
const dropOverlay = byId('drop-overlay');
const zoomLevel = byId('zoom-level');
const demoUrl = `${import.meta.env.BASE_URL}demo.ged`;

let hasSuccessfulLoad = false;
let dragDepth = 0;
let loadSequence = 0;

const viewer = createViewer(treeContainer, {
  onZoom: (scale) => {
    zoomLevel.textContent = `${Math.round(scale * 100)}%`;
  },
});

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function clearMessage() {
  messageRegion.hidden = true;
  messageRegion.replaceChildren();
}

function clearError() {
  errorRegion.hidden = true;
  errorRegion.replaceChildren();
}

function showEmptyState(title, description) {
  emptyTitle.textContent = title;
  emptyDescription.textContent = description;
  emptyState.hidden = false;
}

function showError(message) {
  errorRegion.replaceChildren();
  const card = makeElement('div', 'message-card message-card--error');
  card.setAttribute('role', 'alert');
  card.append(makeElement('div', 'message-summary', 'Could not open this file'));
  card.append(makeElement('div', '', message));
  errorRegion.append(card);
  errorRegion.hidden = false;

  if (!hasSuccessfulLoad) {
    fileStatus.textContent = 'No tree loaded';
    showEmptyState(
      'No tree loaded',
      'Open a valid GEDCOM 5.5.1 UTF-8 file or restore the built-in demo.',
    );
  }
}

function showWarnings(model, layout) {
  const warnings = [...model.warnings, ...layout.warnings];
  if (warnings.length === 0 && model.skipped.length === 0) {
    clearMessage();
    return;
  }

  messageRegion.replaceChildren();
  const card = makeElement('div', 'message-card');
  let summary = `Tree loaded with ${warnings.length} warning${warnings.length === 1 ? '' : 's'}.`;
  if (model.skipped.length > 0) {
    summary = `Incomplete tree: ${model.skipped.length} of ${model.stats.totalIndividuals} people skipped.`;
  }
  card.append(makeElement('div', 'message-summary', summary));

  if (warnings.length > 0) {
    const details = makeElement('details');
    details.append(makeElement('summary', '', 'Review data and layout warnings'));
    const list = makeElement('ul');
    for (const item of warnings) {
      list.append(makeElement('li', '', item.message));
    }
    details.append(list);
    card.append(details);
  }

  messageRegion.append(card);
  messageRegion.hidden = false;
}

function updateStatus(source, model, layout) {
  const groupText = layout.stats.groups === 1 ? '' : ` · ${layout.stats.groups} groups`;
  const peopleText = `${layout.stats.people} ${layout.stats.people === 1 ? 'person' : 'people'}`;
  fileStatus.textContent = `${source} · ${peopleText}${groupText}`;
  fileStatus.title = fileStatus.textContent;
  document.title = `${source} · Genealo`;
  app.dataset.peopleCount = String(layout.stats.people);
  app.dataset.groups = String(layout.stats.groups);
  app.dataset.fallbackGroups = String(layout.stats.fallbackGroups);
  app.dataset.source = source;
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

async function loadText(source, text, sequence = ++loadSequence) {
  if (sequence !== loadSequence) return;
  clearError();
  loading.hidden = false;
  await nextFrame();
  if (sequence !== loadSequence) return;

  try {
    const model = parseGedcom(text);
    const layout = layoutModel(model);
    viewer.render(layout);
    updateStatus(source, model, layout);
    showWarnings(model, layout);
    hasSuccessfulLoad = true;
    if (layout.nodes.length > 0) {
      emptyState.hidden = true;
    } else {
      showEmptyState(
        'No displayable people',
        'Every individual record was skipped. Review the warning details or open another GEDCOM file.',
      );
    }
  } catch (error) {
    if (sequence !== loadSequence) return;
    const message = error instanceof GedcomError
      ? error.message
      : `Unexpected error while rendering the tree: ${error.message}`;
    showError(message);
    if (!(error instanceof GedcomError)) console.error(error);
  } finally {
    if (sequence === loadSequence) loading.hidden = true;
  }
}

async function loadDemo() {
  const sequence = ++loadSequence;
  clearError();
  loading.hidden = false;
  try {
    const response = await fetch(demoUrl);
    if (!response.ok) throw new Error(`Demo request failed with HTTP ${response.status}.`);
    const text = decodeUtf8(await response.arrayBuffer());
    await loadText('Demo family', text, sequence);
  } catch (error) {
    if (sequence !== loadSequence) return;
    showError(`Could not load the built-in demo: ${error.message}`);
    loading.hidden = true;
  }
}

async function loadFile(file) {
  if (!file) return;
  const sequence = ++loadSequence;
  clearError();
  if (!file.name.toLowerCase().endsWith('.ged')) {
    showError('Please choose a file with the .ged extension.');
    loading.hidden = true;
    return;
  }

  try {
    const text = decodeUtf8(await file.arrayBuffer());
    await loadText(file.name, text, sequence);
  } catch (error) {
    if (sequence !== loadSequence) return;
    showError(`Could not read “${file.name}”: ${error.message}`);
    loading.hidden = true;
  }
}

function openFilePicker() {
  fileInput.click();
}

byId('open-button').addEventListener('click', openFilePicker);
byId('empty-open-button').addEventListener('click', openFilePicker);
byId('demo-button').addEventListener('click', loadDemo);
byId('fit-button').addEventListener('click', () => viewer.fit());
byId('zoom-in').addEventListener('click', () => viewer.zoomBy(1.25));
byId('zoom-out').addEventListener('click', () => viewer.zoomBy(0.8));

fileInput.addEventListener('change', async () => {
  const [file] = fileInput.files;
  fileInput.value = '';
  await loadFile(file);
});

const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');
const hideDropOverlay = () => {
  dragDepth = 0;
  dropOverlay.hidden = true;
};

window.addEventListener('dragenter', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  dragDepth += 1;
  dropOverlay.hidden = false;
});

window.addEventListener('dragover', (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
});

window.addEventListener('dragleave', (event) => {
  if (dragDepth === 0) return;
  event.preventDefault();
  dragDepth -= 1;
  if (dragDepth === 0) dropOverlay.hidden = true;
});

window.addEventListener('drop', async (event) => {
  if (!hasFiles(event)) {
    hideDropOverlay();
    return;
  }
  event.preventDefault();
  hideDropOverlay();
  await loadFile(event.dataTransfer.files[0]);
});

window.addEventListener('dragend', hideDropOverlay);
window.addEventListener('blur', hideDropOverlay);

window.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key.toLowerCase() === 'f') viewer.fit();
  if (event.key === '+' || event.key === '=') viewer.zoomBy(1.25);
  if (event.key === '-') viewer.zoomBy(0.8);
});

loadDemo();
