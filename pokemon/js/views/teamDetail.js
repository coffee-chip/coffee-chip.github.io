import { getRival, getTeam, removePokemonFromTeam, reorderPokemonInTeam } from '../data/teamRepository.js';
import { isPokemonAvailableInVersionGroup } from '../data/gameVersions.js';
import {
  getMyPokemon,
  getPokemonInstanceView,
  resolvePokemonInstance
} from '../data/pokemonInstanceRepository.js';
import { getActiveTypes, getMultiplier, getPokemonTypeAdvantageScore, getTypeAdvantageScore } from '../engine/effectiveness.js';
import { state } from '../state.js';
import { createTypeList, createTypeIcon } from '../components/typeBadge.js';
import { createTeamActionsButton } from '../components/teamActionsMenu.js';
import { createPokemonInstanceEditForm } from '../components/pokemonInstanceEditForm.js';
import { createPokemonTeamMenuButton } from '../components/pokemonTeamMenu.js';

const expandedMembers = new Set();
const expandedCounterMatchups = new Set();
let activeTeamDetailMode = 'members';
let activeAnalysisMode = 'defense';
const activeAnalysisRelationships = { defense: new Set(['weak']), offense: new Set(['strong']) };

function el(tag, options = {}) {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.text) node.textContent = options.text;
  return node;
}

function memberExpansionKey(teamId, instanceId) { return `${teamId}:${instanceId}`; }
function getTeamMemberPokemon(instanceId) {
  const instanceView = getPokemonInstanceView(instanceId);
  if (!instanceView) return null;
  if (!instanceView.pokemon) {
    return {
      id: instanceView.instance.speciesId,
      instanceId,
      displayName: instanceView.displayName,
      spriteUrl: null,
      types: []
    };
  }
  return { ...instanceView.pokemon, instanceId, displayName: instanceView.displayName };
}
function createBackLink() {
  const link = el('a', { className: 'secondary-button team-detail-back', text: '← Teams' });
  link.href = '#teams';
  return link;
}
function createTeamDetailTabs(render) {
  const tabs = el('div', { className: 'button-selector button-selector-three-column team-detail-tabs' });
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Team detail view');
  for (const [value, label] of [['members', 'Members'], ['matchups', 'Matchups'], ['advantage', 'Advantage']]) {
    const button = el('button', { className: 'secondary-button button-selector-option team-detail-tab', text: label });
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(activeTeamDetailMode === value));
    button.addEventListener('click', () => { if (activeTeamDetailMode !== value) { activeTeamDetailMode = value; render(); } });
    tabs.append(button);
  }
  return tabs;
}
function createMemberRemoveConfirmation(team, instanceId, pokemon, card, render) {
  card.querySelector('.team-delete-confirmation')?.remove();
  const confirmation = el('div', { className: 'team-delete-confirmation' });
  const message = el('span', { text: `Remove ${pokemon.displayName} from “${team.title}”?` });
  const actions = el('div', { className: 'team-delete-actions' });
  const cancel = el('button', { className: 'secondary-button', text: 'Cancel' });
  const confirm = el('button', { className: 'danger-button', text: 'Remove' });
  cancel.type = confirm.type = 'button';
  cancel.addEventListener('click', () => confirmation.remove());
  confirm.addEventListener('click', () => {
    if (removePokemonFromTeam(team.id, instanceId)) { expandedMembers.delete(memberExpansionKey(team.id, instanceId)); render(); }
  });
  actions.append(cancel, confirm);
  confirmation.append(message, actions);
  card.append(confirmation);
}
function createMemberEditForm(instanceId, canonicalDisplayName, card, render) {
  card.querySelector('.team-member-edit-form')?.remove();
  const form = createPokemonInstanceEditForm({ instanceId, canonicalDisplayName, onSave: render });
  if (!form) return;
  form.classList.add('team-member-edit-form');
  card.append(form);
}
function createAdvantageIconList(types) {
  const list = el('span', { className: 'team-member-advantage-icons' });
  if (!types.length) { list.append(el('span', { className: 'muted', text: 'None' })); return list; }
  for (const type of types) {
    const icon = createTypeIcon(type, { className: 'team-member-advantage-icon' });
    icon.setAttribute('aria-label', `${type} type`); icon.setAttribute('role', 'img');
    const wrapper = el('span', { className: 'team-member-advantage-icon-wrap' }); wrapper.title = type; wrapper.append(icon); list.append(wrapper);
  }
  return list;
}
function createMemberAdvantagePanel(pokemon) {
  const positive = [], negative = [];
  for (const type of getActiveTypes()) { const score = getTypeAdvantageScore(pokemon.types, type); if (score > 0) positive.push(type); else if (score < 0) negative.push(type); }
  const panel = el('section', { className: 'team-member-advantage-panel' });
  const positiveRow = el('div', { className: 'team-member-advantage-row' });
  const negativeRow = el('div', { className: 'team-member-advantage-row' });
  positiveRow.append(el('strong', { text: 'Advantage' }), createAdvantageIconList(positive));
  negativeRow.append(el('strong', { text: 'Disadvantage' }), createAdvantageIconList(negative));
  panel.append(positiveRow, negativeRow); return panel;
}
function createMemberCard(team, instanceId, index, render) {
  const pokemon = getTeamMemberPokemon(instanceId);
  const instanceView = getPokemonInstanceView(instanceId);
  const canonicalDisplayName = instanceView?.pokemon?.displayName ?? `Pokémon #${instanceView?.instance.speciesId ?? '?'}`;
  const expansionKey = memberExpansionKey(team.id, instanceId), expanded = expandedMembers.has(expansionKey);
  const hasTypes = Array.isArray(pokemon.types) && pokemon.types.length;
  const card = el('article', { className: `panel team-detail-member${expanded ? ' team-detail-member-expanded' : ''}` }); card.dataset.memberIndex = String(index);
  const visual = el('div', { className: 'team-detail-member-visual' });
  if (pokemon.spriteUrl) { const image = document.createElement('img'); image.src = pokemon.spriteUrl; image.alt = pokemon.displayName; image.loading = 'lazy'; visual.append(image); }
  else visual.append(el('span', { className: 'muted', text: `#${pokemon.id}` }));
  const content = el('div', { className: 'team-detail-member-content' });
  const header = el('div', { className: 'team-detail-member-header' });
  const names = el('div', { className: 'team-detail-member-names' });
  names.append(
    el('strong', { className: 'team-detail-member-name', text: pokemon.displayName }),
    el('span', { className: 'muted team-detail-member-level-summary', text: `Lv. ${instanceView?.instance.level ?? '—'}` })
  );
  const actions = el('div', { className: 'team-detail-member-actions' });
  const edit = el('button', { className: 'secondary-button team-member-action-button team-detail-edit', text: '✎' });
  const remove = el('button', { className: 'danger-button team-delete-button team-detail-remove', text: '×' });
  const handle = el('span', { className: 'team-drag-handle team-member-drag-handle', text: '↕' });
  edit.type = remove.type = 'button'; edit.setAttribute('aria-label', `Edit name and level for ${pokemon.displayName}`); edit.title = 'Edit name and level';
  edit.addEventListener('click', () => createMemberEditForm(instanceId, canonicalDisplayName, card, render));
  remove.setAttribute('aria-label', `Remove ${pokemon.displayName} from ${team.title}`); remove.title = 'Remove from team';
  remove.addEventListener('click', () => createMemberRemoveConfirmation(team, instanceId, pokemon, card, render));
  handle.setAttribute('aria-label', `Drag to reorder ${pokemon.displayName}`); handle.title = 'Drag to reorder';
  actions.append(edit, remove, handle); header.append(names, actions);
  const details = el('button', { className: 'transparent-button team-detail-member-details' });
  details.type = 'button'; details.disabled = !hasTypes; details.setAttribute('aria-expanded', String(expanded)); details.setAttribute('aria-label', `${expanded ? 'Collapse' : 'Expand'} type advantage summary for ${pokemon.displayName}`);
  if (hasTypes) details.append(createTypeList(pokemon.types));
  else details.append(el('span', { className: 'muted', text: instanceView?.status === 'error' ? 'Types could not be loaded' : 'Loading types…' }));
  details.addEventListener('click', () => { expanded ? expandedMembers.delete(expansionKey) : expandedMembers.add(expansionKey); render(); });
  content.append(header, details); card.append(visual, content); if (expanded && hasTypes) card.append(createMemberAdvantagePanel(pokemon));
  let holdTimer = null, dragging = false, pointerId = null, proposedIndex = index, insertionMarker = null;
  function removeInsertionMarker() { insertionMarker?.remove(); insertionMarker = null; }
  function updateInsertionMarker(clientY) {
    const roster = card.closest('.team-detail-roster'); if (!roster) return;
    const otherCards = [...roster.querySelectorAll('.team-detail-member')].filter(candidate => candidate !== card);
    let insertionIndex = otherCards.length, insertBefore = null;
    for (let candidateIndex = 0; candidateIndex < otherCards.length; candidateIndex += 1) { const candidate = otherCards[candidateIndex], bounds = candidate.getBoundingClientRect(); if (clientY < bounds.top + bounds.height / 2) { insertionIndex = candidateIndex; insertBefore = candidate; break; } }
    proposedIndex = insertionIndex; insertionMarker ??= el('div', { className: 'team-insertion-marker' }); if (insertBefore) roster.insertBefore(insertionMarker, insertBefore); else roster.append(insertionMarker);
  }
  function stopDrag() {
    window.clearTimeout(holdTimer); holdTimer = null; if (pointerId !== null && handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId); pointerId = null;
    if (!dragging) return; dragging = false; card.classList.remove('team-card-dragging'); removeInsertionMarker(); if (proposedIndex !== index) reorderPokemonInTeam(team.id, index, proposedIndex); render();
  }
  handle.addEventListener('pointerdown', event => { if (event.button !== 0) return; pointerId = event.pointerId; proposedIndex = index; handle.setPointerCapture(pointerId); holdTimer = window.setTimeout(() => { dragging = true; card.classList.add('team-card-dragging'); updateInsertionMarker(event.clientY); }, event.pointerType === 'touch' ? 300 : 0); });
  handle.addEventListener('pointermove', event => { if (!dragging) return; event.preventDefault(); updateInsertionMarker(event.clientY); });
  handle.addEventListener('pointerup', stopDrag); handle.addEventListener('pointercancel', stopDrag); handle.addEventListener('lostpointercapture', stopDrag);
  if (instanceView?.status === 'idle') hydrateMemberCard(card, team.id, instanceId, render);
  return card;
}
function hydrateMemberCard(card, teamId, instanceId, render) {
  resolvePokemonInstance(instanceId)
    .catch(error => {
      if (error?.name !== 'AbortError') console.warn('Could not resolve a team member.', error);
    })
    .finally(() => {
      if (!card.isConnected
        || state.route !== 'team'
        || state.routeParams.teamId !== teamId
        || activeTeamDetailMode !== 'members') return;
      const team = getTeam(teamId);
      const index = team?.memberIds.indexOf(instanceId) ?? -1;
      if (!team || index < 0) return;
      card.replaceWith(createMemberCard(team, instanceId, index, render));
    });
}
function createRoster(team, render) {
  const roster = el('section', { className: 'team-detail-roster' });
  if (!team.memberIds.length) roster.append(el('p', { className: 'panel muted', text: 'This team has no Pokémon yet.' }));
  else team.memberIds.forEach((instanceId, index) => roster.append(createMemberCard(team, instanceId, index, render)));
  return roster;
}
function createPokemonColumnHeader(pokemon) {
  const header = document.createElement('th'); header.scope = 'col'; const content = el('span', { className: 'team-matchup-pokemon' });
  if (pokemon.spriteUrl) { const image = document.createElement('img'); image.src = pokemon.spriteUrl; image.alt = ''; image.loading = 'lazy'; content.append(image); }
  content.append(el('span', { className: 'team-matchup-pokemon-name', text: pokemon.displayName })); header.append(content); return header;
}
function getRelationshipRole(mode, relationship, isOpponent) {
  const favorableToTeam = (mode === 'defense' && relationship === 'resistant') || (mode === 'offense' && relationship === 'strong');
  return (isOpponent ? !favorableToTeam : favorableToTeam) ? 'success' : 'danger';
}
function createMatchupCell(results) {
  const cell = document.createElement('td'), result = results.find(candidate => candidate.marked); if (!result) return cell;
  const mark = el('span', { className: `team-matchup-dot team-matchup-dot-${result.role}` }); mark.setAttribute('aria-label', result.label); mark.title = result.label; cell.append(mark); return cell;
}
function getAnalysisCaption(mode, relationships) {
  const selected = [...relationships]; if (!selected.length) return 'Select one or both matchup relationships to display.';
  if (selected.length === 2) return mode === 'defense' ? 'Incoming move types each Pokémon is weak to or resists.' : 'Defending types each Pokémon is strong or weak against.';
  const relationship = selected[0]; if (mode === 'defense') return relationship === 'weak' ? 'Incoming move types that are super effective against each Pokémon.' : 'Incoming move types that each Pokémon resists or is immune to.';
  return relationship === 'strong' ? 'Defending types that at least one of each Pokémon’s own move types is super effective against.' : 'Defending types that resist or are immune to all of each Pokémon’s own move types.';
}
function getMatchupResult(member, type, mode, relationship) {
  if (mode === 'defense') { const multiplier = getMultiplier(type, member.types); return { marked: relationship === 'weak' ? multiplier > 1 : multiplier < 1, label: `${type} moves deal ${multiplier}× damage to ${member.displayName}` }; }
  const multipliers = member.types.map(attackingType => ({ attackingType, multiplier: getMultiplier(attackingType, [type]) }));
  if (relationship === 'strong') { const effective = multipliers.filter(entry => entry.multiplier > 1); return { marked: effective.length > 0, label: `${member.displayName}: ${effective.map(entry => entry.attackingType).join(' or ')} moves are super effective against ${type}` }; }
  return { marked: multipliers.every(entry => entry.multiplier < 1), label: `${member.displayName}: all own-type moves are resisted or ineffective against ${type}` };
}
function getResolvedTeamPokemon(team) {
  return team.memberIds.map(instanceId => {
    const instanceView = getPokemonInstanceView(instanceId);
    return instanceView?.pokemon
      ? {
          ...instanceView.pokemon,
          instanceId,
          displayName: instanceView.displayName,
          level: Number.isInteger(instanceView.instance.level) ? instanceView.instance.level : null
        }
      : null;
  }).filter(member => Array.isArray(member?.types) && member.types.length);
}
function getResolutionMessage(instanceIds) {
  const views = instanceIds.map(instanceId => getPokemonInstanceView(instanceId));
  return views.some(instanceView => instanceView?.status === 'error')
    ? 'Some matchup data could not be loaded.'
    : 'Loading matchup data…';
}
function getTeamResolutionMessage(team) { return getResolutionMessage(team.memberIds); }
function createAnalysisTable(pokemon, mode, relationships, team) {
  const wrapper = el('div', { className: 'team-matchup-table-scroll' }), table = el('table', { className: 'team-matchup-table' }), caption = document.createElement('caption'); caption.textContent = getAnalysisCaption(mode, relationships); table.append(caption);
  const head = document.createElement('thead'), headRow = document.createElement('tr'), corner = document.createElement('th'); corner.scope = 'col'; corner.setAttribute('aria-label', 'Type'); headRow.append(corner); for (const member of pokemon) headRow.append(createPokemonColumnHeader(member)); head.append(headRow); table.append(head);
  const body = document.createElement('tbody');
  for (const type of getActiveTypes()) { const row = document.createElement('tr'), typeHeader = document.createElement('th'); typeHeader.scope = 'row'; typeHeader.title = type; typeHeader.setAttribute('aria-label', `${type} type`); typeHeader.append(createTypeIcon(type, { className: 'team-matchup-type-icon' })); row.append(typeHeader); for (const member of pokemon) { const results = [...relationships].map(relationship => ({ ...getMatchupResult(member, type, mode, relationship), role: getRelationshipRole(mode, relationship, team.isOpponent === true) })); row.append(createMatchupCell(results)); } body.append(row); }
  table.append(body); wrapper.append(table); return wrapper;
}
function createAnalysisSelector(className, label, options, activeValue, onChange) {
  const selector = el('div', { className }); selector.setAttribute('role', 'tablist'); selector.setAttribute('aria-label', label);
  for (const option of options) { const active = option.value === activeValue, button = el('button', { className: active ? 'primary-button' : 'secondary-button', text: option.label }); button.type = 'button'; button.setAttribute('role', 'tab'); button.setAttribute('aria-selected', String(active)); button.addEventListener('click', () => onChange(option.value)); selector.append(button); }
  return selector;
}
function createRelationshipToggles(mode, team, render) {
  const options = mode === 'defense' ? [{ value: 'weak', label: 'Weak' }, { value: 'resistant', label: 'Resistant' }] : [{ value: 'strong', label: 'Strong' }, { value: 'weak', label: 'Weak' }];
  const selected = activeAnalysisRelationships[mode], group = el('div', { className: 'team-analysis-relationship-tabs' }); group.setAttribute('role', 'group'); group.setAttribute('aria-label', `${mode} matchup relationships`);
  for (const option of options) { const active = selected.has(option.value), role = getRelationshipRole(mode, option.value, team.isOpponent === true), button = el('button', { className: `secondary-button team-analysis-status-${role}${active ? ' team-analysis-status-active' : ''}`, text: option.label }); button.type = 'button'; button.setAttribute('aria-pressed', String(active)); button.addEventListener('click', () => { active ? selected.delete(option.value) : selected.add(option.value); render(); }); group.append(button); }
  return group;
}
function createAnalysis(team, render) {
  const section = el('section', { className: 'team-analysis' }); section.append(createAnalysisSelector('team-analysis-tabs', 'Team matchup direction', [{ value: 'defense', label: 'Defense' }, { value: 'offense', label: 'Offense' }], activeAnalysisMode, mode => { activeAnalysisMode = mode; render(); })); section.append(createRelationshipToggles(activeAnalysisMode, team, render));
  const relationships = activeAnalysisRelationships[activeAnalysisMode], pokemon = getResolvedTeamPokemon(team);
  if (pokemon.length !== team.memberIds.length) section.append(el('p', { className: 'muted', text: getTeamResolutionMessage(team) })); else if (!pokemon.length) section.append(el('p', { className: 'muted', text: 'Add Pokémon to this team to analyze its matchups.' })); else section.append(createAnalysisTable(pokemon, activeAnalysisMode, relationships, team)); return section;
}
function getAdvantageIntensity(score) { const magnitude = Math.abs(score); return magnitude >= 3 ? 3 : magnitude >= 2 ? 2 : 1; }
function createOverallMatchupMatrix(team) {
  const section = el('section', { className: 'team-overall-matchups' }), pokemon = getResolvedTeamPokemon(team); section.append(el('h3', { className: 'team-overall-matchups-title', text: 'Overall type matchups' }));
  if (pokemon.length !== team.memberIds.length) { section.append(el('p', { className: 'muted', text: getTeamResolutionMessage(team) })); return section; }
  if (!pokemon.length) { section.append(el('p', { className: 'muted', text: 'Add Pokémon to this team to analyze its matchups.' })); return section; }
  const isOpponent = team.isOpponent === true, role = isOpponent ? 'danger' : 'success', wrapper = el('div', { className: 'team-matchup-table-scroll' }), table = el('table', { className: 'team-matchup-table team-overall-matchup-table' }), caption = document.createElement('caption'); caption.textContent = isOpponent ? 'Types that have an overall advantage against each opponent Pokémon.' : 'Types that each Pokémon has an overall advantage against.'; table.append(caption);
  const head = document.createElement('thead'), headRow = document.createElement('tr'), corner = document.createElement('th'); corner.scope = 'col'; corner.setAttribute('aria-label', 'Type'); headRow.append(corner); for (const member of pokemon) headRow.append(createPokemonColumnHeader(member)); head.append(headRow); table.append(head);
  const body = document.createElement('tbody');
  for (const type of getActiveTypes()) { const row = document.createElement('tr'), typeHeader = document.createElement('th'); typeHeader.scope = 'row'; typeHeader.title = type; typeHeader.setAttribute('aria-label', `${type} type`); typeHeader.append(createTypeIcon(type, { className: 'team-matchup-type-icon' })); row.append(typeHeader); for (const member of pokemon) { const score = getTypeAdvantageScore(member.types, type), shouldMark = isOpponent ? score < 0 : score > 0, cell = document.createElement('td'); if (shouldMark) { const intensity = getAdvantageIntensity(score), dot = el('span', { className: `team-advantage-dot team-advantage-dot-${role} team-advantage-dot-${intensity}` }), perspectiveScore = isOpponent ? -score : score, label = isOpponent ? `${type} has advantage score ${perspectiveScore} against ${member.displayName}` : `${member.displayName} has advantage score ${score} against ${type}`; dot.setAttribute('aria-label', label); dot.title = label; cell.append(dot); } row.append(cell); } body.append(row); }
  table.append(body); wrapper.append(table); section.append(wrapper); return section;
}

function getEligibleMyPokemon() {
  return getMyPokemon().filter(instance => isPokemonAvailableInVersionGroup(
    instance.speciesId,
    state.settings.gameVersionGroup
  ));
}

function getResolvedMyPokemon(instances) {
  return instances.map((instance, manualIndex) => {
    const instanceView = getPokemonInstanceView(instance.id);
    if (!instanceView?.pokemon?.types?.length) return null;
    return {
      ...instanceView.pokemon,
      instanceId: instance.id,
      displayName: instanceView.displayName,
      level: Number.isInteger(instance.level) ? instance.level : null,
      manualIndex
    };
  }).filter(Boolean);
}

const COUNTER_RANKING_EPSILON = 1e-10;
const COUNTER_LEVEL_LOG_BASE = Math.log(1.5);

function getCounterLevelFactor(pokemonLevel, opponentLevel) {
  if (!Number.isInteger(pokemonLevel) || !Number.isInteger(opponentLevel)) return null;
  return Math.log(pokemonLevel / opponentLevel) / COUNTER_LEVEL_LOG_BASE;
}

function counterRankingScoresMatch(first, second) {
  return Math.abs(first - second) <= COUNTER_RANKING_EPSILON;
}

function compareCounterCandidates(first, second) {
  const rankingDifference = second.rankingScore - first.rankingScore;
  if (!counterRankingScoresMatch(first.rankingScore, second.rankingScore)) return rankingDifference;
  if (first.levelFactor === null || second.levelFactor === null) {
    if (first.pokemon.level === null && second.pokemon.level !== null) return 1;
    if (first.pokemon.level !== null && second.pokemon.level === null) return -1;
    if (first.pokemon.level !== second.pokemon.level) return second.pokemon.level - first.pokemon.level;
  }
  return first.pokemon.manualIndex - second.pokemon.manualIndex;
}

function getRankedCounters(opponent, ownedPokemon) {
  return ownedPokemon
    .map(pokemon => {
      const score = getPokemonTypeAdvantageScore(pokemon.types, opponent.types);
      const levelFactor = getCounterLevelFactor(pokemon.level, opponent.level);
      return { pokemon, score, levelFactor, rankingScore: score + (levelFactor ?? 0) };
    })
    .sort(compareCounterCandidates);
}

function createCounterIdentity(pokemon, { label, href = '' } = {}) {
  const identity = el(href ? 'a' : 'div', { className: 'team-counter-identity' });
  if (href) identity.href = href;
  const visual = el('span', { className: 'team-counter-visual' });
  if (pokemon.spriteUrl) {
    const image = document.createElement('img');
    image.src = pokemon.spriteUrl;
    image.alt = '';
    image.loading = 'lazy';
    visual.append(image);
  } else visual.append(el('span', { className: 'muted', text: `#${pokemon.id}` }));
  const content = el('span', { className: 'team-counter-content' });
  content.append(
    el('span', { className: 'muted team-counter-label', text: label }),
    el('strong', { className: label === 'Against' ? 'team-counter-opponent-name' : 'team-counter-recommendation-name', text: pokemon.displayName }),
    createTypeList(pokemon.types)
  );
  identity.append(visual, content);
  return identity;
}

function getCounterResultLabel(score) {
  if (score > 0) return `Type advantage +${score}`;
  if (score < 0) return `Type disadvantage ${score}`;
  return 'Even type matchup';
}

function createCounterMatchup(root, teamId, rival, opponent, rankedCounters, render) {
  const expansionKey = memberExpansionKey(teamId, opponent.instanceId);
  const expanded = expandedCounterMatchups.has(expansionKey);
  const displayedCounters = rankedCounters.slice(0, expanded ? 4 : 1);
  const card = el('article', { className: 'panel team-counter-matchup' });
  card.append(createCounterIdentity(opponent, { label: 'Against' }));
  const candidates = el('div', { className: 'team-counter-candidates' });
  displayedCounters.forEach((counter, index) => {
    const candidate = el('div', { className: 'team-counter-candidate' });
    const option = el('div', { className: 'team-counter-option' });
    option.append(createCounterIdentity(counter.pokemon, {
      label: index === 0 ? 'Top matchup' : `Alternative ${index + 1}`,
      href: `#my-pokemon/${encodeURIComponent(counter.pokemon.instanceId)}`
    }));
    const addButton = createPokemonTeamMenuButton({
      root,
      card: candidate,
      pokemon: counter.pokemon,
      instance: { id: counter.pokemon.instanceId }
    });
    const alreadyOnRival = rival.memberIds.includes(counter.pokemon.instanceId);
    if (alreadyOnRival) {
      addButton.textContent = '✓';
      addButton.classList.add('success-button');
      addButton.setAttribute('aria-label', `${counter.pokemon.displayName} is already on ${rival.title}; add to another team`);
      addButton.title = `Already on ${rival.title}`;
    }
    option.append(addButton);
    const level = counter.pokemon.level === null ? 'Level not set' : `Lv. ${counter.pokemon.level}`;
    candidate.append(option, el('p', {
      className: 'team-counter-result',
      text: `${getCounterResultLabel(counter.score)} · ${level}`
    }));
    candidates.append(candidate);
  });
  const alternativeCount = Math.min(4, rankedCounters.length) - 1;
  if (alternativeCount > 0) {
    const toggle = el('button', {
      className: 'secondary-button team-counter-toggle',
      text: expanded ? 'Show top only' : `Show ${alternativeCount} alternative${alternativeCount === 1 ? '' : 's'}`
    });
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.addEventListener('click', () => {
      expanded ? expandedCounterMatchups.delete(expansionKey) : expandedCounterMatchups.add(expansionKey);
      render();
    });
    candidates.append(toggle);
  }
  card.append(candidates);
  return card;
}

function createCounterRecommendations(team, render, root) {
  const section = el('section', { className: 'team-counter-recommendations' });
  section.append(
    el('h3', { className: 'team-counter-title', text: 'Best matchups from My Pokémon' }),
    el('p', { className: 'muted team-counter-intro', text: 'Type advantage is adjusted by relative level. Expand a matchup to compare up to four choices.' })
  );
  const opponentPokemon = getResolvedTeamPokemon(team);
  if (opponentPokemon.length !== team.memberIds.length) {
    section.append(el('p', { className: 'muted', text: getTeamResolutionMessage(team) }));
    return section;
  }
  if (!opponentPokemon.length) {
    section.append(el('p', { className: 'panel muted', text: 'Add Pokémon to this opponent team to compare matchups.' }));
    return section;
  }
  const ownedInstances = getEligibleMyPokemon();
  if (!ownedInstances.length) {
    section.append(el('p', { className: 'panel muted', text: 'Add an available Pokémon to My Pokémon to see recommendations.' }));
    return section;
  }
  const ownedPokemon = getResolvedMyPokemon(ownedInstances);
  if (ownedPokemon.length !== ownedInstances.length) {
    section.append(el('p', { className: 'muted', text: getResolutionMessage(ownedInstances.map(instance => instance.id)) }));
    return section;
  }
  const rival = getRival(team.id);
  for (const opponent of opponentPokemon) {
    const counters = getRankedCounters(opponent, ownedPokemon);
    if (counters.length) section.append(createCounterMatchup(root, team.id, rival, opponent, counters, render));
  }
  return section;
}

async function loadTeamPokemon(team, render) {
  const versionGroup = state.settings.gameVersionGroup;
  const relevantIds = [...team.memberIds];
  if (activeTeamDetailMode === 'advantage' && team.isOpponent) {
    relevantIds.push(...getEligibleMyPokemon().map(instance => instance.id));
  }
  const pending = [...new Set(relevantIds)].filter(instanceId => {
    const status = getPokemonInstanceView(instanceId)?.status;
    return status === 'idle' || status === 'loading';
  });
  if (!pending.length) return;
  await Promise.allSettled(pending.map(resolvePokemonInstance));
  if (state.route === 'team'
    && state.routeParams.teamId === team.id
    && state.settings.gameVersionGroup === versionGroup
    && activeTeamDetailMode !== 'members') render();
}
export function renderTeamDetail(container, render) {
  const team = getTeam(state.routeParams.teamId), page = el('section', { className: 'page team-detail-page' }); page.append(createBackLink());
  if (!team) { const panel = el('section', { className: 'panel' }); panel.append(el('p', { className: 'muted', text: 'That team no longer exists.' })); page.append(panel); container.replaceChildren(page); return; }
  const heading = el('div', { className: 'team-detail-heading team-actions-host' });
  heading.append(el('h2', { className: `team-detail-title${team.isOpponent ? ' team-detail-title-opponent' : ''}`, text: team.title }));
  heading.append(createTeamActionsButton(team, heading, render, { onDelete: () => { location.hash = 'teams'; } }));
  page.append(heading, createTeamDetailTabs(render));
  if (activeTeamDetailMode === 'members') page.append(createRoster(team, render));
  else if (activeTeamDetailMode === 'matchups') page.append(createAnalysis(team, render));
  else {
    page.append(createOverallMatchupMatrix(team));
    if (team.isOpponent) page.append(createCounterRecommendations(team, render, container));
  }
  container.replaceChildren(page);
  if (activeTeamDetailMode !== 'members') void loadTeamPokemon(team, render);
}
