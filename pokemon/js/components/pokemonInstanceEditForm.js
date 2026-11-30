import {
  getPokemonInstance,
  isPokemonInMyPokemon,
  setPokemonInstanceDetails
} from '../data/pokemonInstanceRepository.js';

function el(tag, options = {}) {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.text) node.textContent = options.text;
  return node;
}

export function createPokemonInstanceEditForm({ instanceId, canonicalDisplayName, onSave }) {
  const instance = getPokemonInstance(instanceId);
  if (!instance) return null;

  const form = el('form', { className: 'pokemon-instance-edit-form' });
  const nameInput = document.createElement('input');
  nameInput.className = 'pokemon-instance-edit-name';
  nameInput.type = 'text';
  nameInput.maxLength = 60;
  nameInput.value = instance.nickname ?? '';
  nameInput.placeholder = canonicalDisplayName;
  nameInput.setAttribute('aria-label', `Name for ${canonicalDisplayName}`);

  const levelInput = document.createElement('input');
  levelInput.className = 'pokemon-instance-edit-level';
  levelInput.type = 'number';
  levelInput.inputMode = 'numeric';
  levelInput.min = '1';
  levelInput.max = '100';
  levelInput.step = '1';
  levelInput.value = instance.level ?? '';
  levelInput.placeholder = 'Level';
  levelInput.required = isPokemonInMyPokemon(instanceId);
  levelInput.setAttribute('aria-label', `Level for ${canonicalDisplayName}`);

  const actions = el('div', { className: 'pokemon-instance-edit-actions' });
  const cancel = el('button', { className: 'secondary-button', text: 'Cancel' });
  const save = el('button', { className: 'primary-button', text: 'Save' });
  cancel.type = 'button';
  save.type = 'submit';
  cancel.addEventListener('click', () => form.remove());
  form.addEventListener('submit', event => {
    event.preventDefault();
    const level = levelInput.value === '' ? null : Number(levelInput.value);
    const updated = setPokemonInstanceDetails(instanceId, { nickname: nameInput.value, level });
    if (!updated) {
      levelInput.setCustomValidity('Enter a whole-number level from 1 to 100.');
      levelInput.reportValidity();
      return;
    }
    levelInput.setCustomValidity('');
    onSave?.(updated);
  });

  levelInput.addEventListener('input', () => levelInput.setCustomValidity(''));
  actions.append(cancel, save);
  form.append(nameInput, levelInput, actions);
  queueMicrotask(() => {
    if (!form.isConnected) return;
    nameInput.focus();
    nameInput.select();
  });
  return form;
}
