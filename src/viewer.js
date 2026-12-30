import { select, zoom, zoomIdentity } from 'd3';

const truncate = (value, maximum = 21) => {
  const text = String(value ?? '');
  return text.length > maximum ? `${text.slice(0, maximum - 1).trimEnd()}…` : text;
};

export function createViewer(container, { onZoom = () => {} } = {}) {
  const svg = select(container)
    .append('svg')
    .attr('class', 'tree-svg')
    .attr('role', 'img')
    .attr('aria-label', 'Interactive family tree. Drag to pan and scroll or pinch to zoom.');

  const definitions = svg.append('defs');
  const filter = definitions.append('filter')
    .attr('id', 'card-shadow')
    .attr('x', '-30%')
    .attr('y', '-30%')
    .attr('width', '160%')
    .attr('height' , '170%');
  filter.append('feDropShadow')
    .attr('dx', 0)
    .attr('dy', 2)
    .attr('stdDeviation', 3)
    .attr('flood-color', '#26372f')
    .attr('flood-opacity', 0.09);

  const viewport = svg.append('g').attr('class', 'tree-viewport');
  const linksLayer = viewport.append('g').attr('class', 'links-layer');
  const labelsLayer = viewport.append('g').attr('class', 'labels-layer');
  const nodesLayer = viewport.append('g').attr('class', 'nodes-layer');

  let currentLayout = null;
  let currentTransform = zoomIdentity;

  const zoomBehavior = zoom()
    .scaleExtent([0.02, 5])
    .on('zoom', (event) => {
      currentTransform = event.transform;
      viewport.attr('transform', currentTransform);
      onZoom(currentTransform.k);
    });

  svg.call(zoomBehavior).on('dblclick.zoom', null);

  function applyTransform(transform, animate = false) {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (animate && !reducedMotion) {
      svg.transition().duration(280).call(zoomBehavior.transform, transform);
    } else {
      svg.call(zoomBehavior.transform, transform);
    }
  }

  function fit(animate = true) {
    if (!currentLayout || currentLayout.nodes.length === 0) return;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;

    const horizontalPadding = width < 600 ? 24 : 64;
    const verticalPadding = width < 600 ? 240 : 200;
    const scale = Math.max(0.02, Math.min(
      (width - horizontalPadding) / currentLayout.width,
      (height - verticalPadding) / currentLayout.height,
      1.35,
    ));
    const x = (width - currentLayout.width * scale) / 2;
    const y = (height - currentLayout.height * scale) / 2 + (width < 600 ? 70 : 12);
    applyTransform(zoomIdentity.translate(x, y).scale(scale), animate);
  }

  function zoomBy(factor) {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) svg.call(zoomBehavior.scaleBy, factor);
    else svg.transition().duration(180).call(zoomBehavior.scaleBy, factor);
  }

  function render(layout) {
    currentLayout = layout;
    linksLayer.selectAll('*').remove();
    labelsLayer.selectAll('*').remove();
    nodesLayer.selectAll('*').remove();
    svg.attr('aria-label', `Family tree with ${layout.nodes.length} people in ${layout.components.length} family groups.`);

    linksLayer.selectAll('path')
      .data(layout.links, (link) => link.id)
      .join('path')
      .attr('class', (link) => `tree-link tree-link--${link.type}`)
      .attr('d', (link) => link.path)
      .attr('data-link-id', (link) => link.id);

    if (layout.components.length > 1) {
      labelsLayer.selectAll('text')
        .data(layout.components)
        .join('text')
        .attr('class', 'component-label')
        .attr('x', (component) => component.x + 18)
        .attr('y', (component) => component.y + 24)
        .text((component) => component.label);
    }

    const nodes = nodesLayer.selectAll('g')
      .data(layout.nodes, (node) => node.id)
      .join('g')
      .attr('class', 'person-node')
      .attr('transform', (node) => `translate(${node.x} ${node.y})`)
      .attr('data-person-id', (node) => node.id)
      .attr('data-testid', 'person-node')
      .attr('role', 'group')
      .attr('aria-label', (node) => `${node.person.name}${node.person.lifespan ? `, ${node.person.lifespan}` : ''}`);

    nodes.append('title').text((node) => {
      const dates = [node.person.birthDate && `Born: ${node.person.birthDate}`, node.person.deathDate && `Died: ${node.person.deathDate}`]
        .filter(Boolean)
        .join('\n');
      return `${node.person.name}${dates ? `\n${dates}` : ''}`;
    });

    nodes.append('rect')
      .attr('class', 'person-card')
      .attr('x', (node) => -node.width / 2)
      .attr('y', (node) => -node.height / 2)
      .attr('width', (node) => node.width)
      .attr('height', (node) => node.height)
      .attr('rx', 12)
      .attr('filter', 'url(#card-shadow)');

    nodes.append('text')
      .attr('class', 'person-name')
      .attr('text-anchor', 'middle')
      .attr('y', -5)
      .text((node) => truncate(node.person.name));

    nodes.append('text')
      .attr('class', 'person-lifespan')
      .attr('text-anchor', 'middle')
      .attr('y', 15)
      .text((node) => truncate(node.person.lifespan, 24));

    const width = container.clientWidth;
    const height = container.clientHeight;
    const needsFocusedStart = currentLayout.width > width * 1.5 || currentLayout.height > height * 1.5;
    if (needsFocusedStart && currentLayout.nodes.length > 0) {
      const focusNode = currentLayout.nodes.reduce((earliest, node) => {
        const year = node.person.birthYear ?? Number.POSITIVE_INFINITY;
        const earliestYear = earliest.person.birthYear ?? Number.POSITIVE_INFINITY;
        return year < earliestYear || (
          year === earliestYear && node.person.name.localeCompare(earliest.person.name) < 0
        ) ? node : earliest;
      });
      const scale = width < 600 ? 0.75 : 0.85;
      const targetX = width / 2;
      const targetY = width < 600 ? 220 : 160;
      const x = targetX - focusNode.x * scale;
      const y = targetY - focusNode.y * scale;
      applyTransform(zoomIdentity.translate(x, y).scale(scale), false);
    } else {
      fit(false);
    }
  }

  function destroy() {
    svg.on('.zoom', null);
    svg.remove();
  }

  return {
    render,
    fit,
    zoomBy,
    destroy,
    getTransform: () => currentTransform,
  };
}
