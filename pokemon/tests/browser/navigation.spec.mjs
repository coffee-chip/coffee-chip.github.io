import { expect, test } from '@playwright/test';

const DATABASE_NAME = 'pokemon-type-trainer';
const DATABASE_VERSION = 2;

function seededAppState() {
  const instanceId = 'ci-owned-bulbasaur';
  const secondInstanceId = 'ci-owned-squirtle';
  const thirdInstanceId = 'ci-owned-squirtle-two';
  const fireOpponentId = 'ci-opponent-charmander';
  const rockOpponentId = 'ci-opponent-geodude';
  const poisonOpponentId = 'ci-opponent-nidorino';
  return {
    version: 14,
    settings: {
      paletteTheme: 'classic',
      appearance: 'system',
      gameVersionGroup: 'firered-leafgreen',
      developer: { autoUpdateOnLaunch: false, showOverlay: false, showErrorOverlay: false },
      quiz: { defaultMode: 'choose-switch', modes: { 'choose-switch': {} } }
    },
    progress: { quizStats: {}, relationshipStats: {}, pokemonRecognitionStats: {} },
    starredMoves: [],
    recentPokemonIds: [],
    pokemonInstances: {
      [instanceId]: { id: instanceId, speciesId: 1, nickname: 'Sprout', level: 50, currentMoves: ['tackle'] },
      [secondInstanceId]: { id: secondInstanceId, speciesId: 7, nickname: 'Shell', level: 30, currentMoves: ['tackle'] },
      [thirdInstanceId]: { id: thirdInstanceId, speciesId: 7, nickname: 'Tide', level: 30, currentMoves: ['tackle'] },
      [fireOpponentId]: { id: fireOpponentId, speciesId: 4, nickname: 'Blaze', level: 20, currentMoves: [] },
      [rockOpponentId]: { id: rockOpponentId, speciesId: 74, nickname: 'Pebble', level: null, currentMoves: [] },
      [poisonOpponentId]: { id: poisonOpponentId, speciesId: 33, nickname: 'Needle', level: 35, currentMoves: [] }
    },
    myPokemonIds: [instanceId, secondInstanceId, thirdInstanceId],
    teams: [
      { id: 'my-team', title: 'My team', isOpponent: false, rivalTeamId: null, memberIds: [instanceId] },
      { id: 'opponents', title: 'Opponents', isOpponent: true, rivalTeamId: null, memberIds: [fireOpponentId, rockOpponentId, poisonOpponentId] }
    ]
  };
}

function seededPokemon() {
  const record = ({ id, name, displayName, types }) => ({
    cacheSchemaVersion: 2, id, name, displayName, currentTypes: types, typeHistory: [],
    spriteUrl: './icons/app-icon.svg', speciesName: name,
    evolution: { previous: [], next: [] }, encounterLocations: {}, levelUpMoveHistory: [],
    fetchedAt: new Date().toISOString()
  });
  return [
    record({ id: 1, name: 'bulbasaur', displayName: 'Bulbasaur', types: ['grass', 'poison'] }),
    record({ id: 4, name: 'charmander', displayName: 'Charmander', types: ['fire'] }),
    record({ id: 7, name: 'squirtle', displayName: 'Squirtle', types: ['water'] }),
    record({ id: 33, name: 'nidorino', displayName: 'Nidorino', types: ['poison'] }),
    record({ id: 74, name: 'geodude', displayName: 'Geodude', types: ['rock', 'ground'] })
  ];
}

async function seedPopulatedTeam(page) {
  await page.goto('/pokemon/ci-seed-origin');
  await page.evaluate(async ({ databaseName, databaseVersion, appState, pokemon }) => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(databaseName);
      request.onsuccess = resolve;
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('IndexedDB reset was blocked.'));
    });

    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, databaseVersion);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore('app-state', { keyPath: 'key' });
        const pokemonStore = db.createObjectStore('pokemon', { keyPath: 'id' });
        pokemonStore.createIndex('name', 'name', { unique: true });
        db.createObjectStore('moves', { keyPath: 'name' });
        db.createObjectStore('pokemon-name-indexes', { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

    await new Promise((resolve, reject) => {
      const transaction = database.transaction(['app-state', 'pokemon'], 'readwrite');
      transaction.objectStore('app-state').put({ key: 'current', data: appState });
      for (const record of pokemon) transaction.objectStore('pokemon').put(record);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    database.close();
  }, {
    databaseName: DATABASE_NAME,
    databaseVersion: DATABASE_VERSION,
    appState: seededAppState(),
    pokemon: seededPokemon()
  });
}

async function expectOwnedPokemon(page) {
  await expect(page).toHaveURL(/#my-pokemon$/);
  await expect(page.locator('.owned-pokemon-page')).toBeVisible();
  await expect(page.locator('.owned-pokemon-name')).toHaveText(['Sprout', 'Shell', 'Tide']);
}

async function expectTeams(page) {
  await expect(page).toHaveURL(/#teams$/);
  await expect(page.locator('.teams-page')).toBeVisible();
  await expect(page.locator('.team-pokemon-slot img')).toHaveCount(4);
  await expect(page.locator('.team-pokemon-slot').first()).toHaveAttribute('aria-label', 'Sprout');
}

test('a populated team remains navigable and hydrated across repeated route changes', async ({ page }) => {
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await seedPopulatedTeam(page);
  await page.goto('/pokemon/#my-pokemon');
  await expectOwnedPokemon(page);

  const sproutCard = page.locator('.owned-pokemon-card').filter({ hasText: 'Sprout' });
  await sproutCard.getByRole('button', { name: 'Edit name and level for Sprout' }).click();
  const ownedEditForm = sproutCard.locator('.pokemon-instance-edit-form');
  await expect(ownedEditForm.getByRole('textbox', { name: 'Name for Bulbasaur' })).toBeFocused();
  await expect(ownedEditForm.getByRole('spinbutton', { name: 'Level for Bulbasaur' })).toHaveValue('50');
  await ownedEditForm.getByRole('spinbutton', { name: 'Level for Bulbasaur' }).fill('46');
  await ownedEditForm.getByRole('button', { name: 'Save' }).click();
  await expect(sproutCard.locator('.owned-pokemon-level-summary')).toHaveText('Lv. 46');

  const addButton = page.getByRole('button', { name: 'Add Pokémon' });
  await expect(addButton).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Pokémon name' })).toHaveCount(0);
  await addButton.click();
  await expect(page.getByRole('searchbox', { name: 'Pokémon name' })).toBeFocused();
  await page.getByRole('button', { name: 'Close Add Pokémon' }).click();
  await expect(page.getByRole('searchbox', { name: 'Pokémon name' })).toHaveCount(0);

  const filter = page.getByRole('searchbox', { name: 'Search My Pokémon' });
  const visibleNames = page.locator('.owned-pokemon-card:not([hidden]) .owned-pokemon-name');
  await filter.fill('missing');
  await expect(visibleNames).toHaveCount(0);
  await expect(page.locator('.owned-pokemon-count')).toHaveText('0 matching Pokémon');
  await filter.fill('prout');
  await expect(visibleNames).toHaveCount(0);
  await filter.fill('spr');
  await expect(visibleNames).toHaveText(['Sprout']);
  await filter.fill('rass');
  await expect(visibleNames).toHaveCount(0);
  await filter.fill('gra');
  await expect(visibleNames).toHaveText(['Sprout']);
  await filter.fill('wat');
  await expect(visibleNames).toHaveText(['Shell', 'Tide']);
  await filter.fill('');

  const sort = page.getByRole('combobox', { name: 'Sort' });
  await sort.selectOption('level-descending');
  await expect(page.locator('.owned-pokemon-name')).toHaveText(['Sprout', 'Shell', 'Tide']);
  await expect(page.locator('.owned-pokemon-drag-handle').first()).toHaveAttribute('aria-disabled', 'true');
  await sort.selectOption('level-ascending');
  await expect(page.locator('.owned-pokemon-name')).toHaveText(['Shell', 'Tide', 'Sprout']);
  await sort.selectOption('advantage');
  const firstType = page.getByRole('combobox', { name: 'First type' });
  const secondType = page.getByRole('combobox', { name: 'Second type (optional)' });
  await expect(firstType).toBeVisible();
  await expect(secondType).toBeDisabled();
  await firstType.selectOption('normal');
  await expect(page.locator('.owned-pokemon-name')).toHaveText(['Sprout', 'Shell', 'Tide']);
  await firstType.selectOption('fire');
  await expect(page.locator('.owned-pokemon-name')).toHaveText(['Shell', 'Tide', 'Sprout']);
  await expect(secondType).toBeEnabled();
  await expect(secondType.locator('option[value="fire"]')).toHaveCount(0);
  await secondType.selectOption('rock');
  await expect(page.locator('.owned-pokemon-name')).toHaveText(['Shell', 'Tide', 'Sprout']);
  await firstType.selectOption('water');
  await expect(page.locator('.owned-pokemon-name')).toHaveText(['Sprout', 'Shell', 'Tide']);
  await expect(page.locator('.owned-pokemon-drag-handle').first()).toHaveAttribute('aria-disabled', 'true');
  await sort.selectOption('manual');
  await expect(page.locator('.owned-pokemon-name')).toHaveText(['Sprout', 'Shell', 'Tide']);
  await expect(page.locator('.owned-pokemon-drag-handle').first()).toHaveAttribute('aria-disabled', 'false');

  for (let pass = 0; pass < 3; pass += 1) {
    await page.getByRole('tab', { name: 'Teams' }).click();
    await expectTeams(page);
    await page.getByRole('tab', { name: 'My Pokémon' }).click();
    await expectOwnedPokemon(page);
  }

  await page.getByRole('tab', { name: 'Teams' }).click();
  await expectTeams(page);
  await page.getByRole('link', { name: 'Open My team' }).click();
  await expect(page).toHaveURL(/#team\/my-team$/);
  await expect(page.locator('.team-detail-member-name')).toHaveText('Sprout');
  await expect(page.locator('.team-detail-member-level-summary')).toHaveText('Lv. 46');

  await page.getByRole('link', { name: 'Teams', exact: true }).click();
  await expectOwnedPokemon(page);
  await page.getByRole('tab', { name: 'Teams' }).click();
  await expectTeams(page);
  await page.getByRole('link', { name: 'Open Opponents' }).click();
  await expect(page).toHaveURL(/#team\/opponents$/);
  await expect(page.locator('.team-detail-member-name')).toHaveText(['Blaze', 'Pebble', 'Needle']);
  await expect(page.locator('.team-detail-member-level-summary')).toHaveText(['Lv. 20', 'Lv. —', 'Lv. 35']);
  const pebbleCard = page.locator('.team-detail-member').filter({ hasText: 'Pebble' });
  await pebbleCard.getByRole('button', { name: 'Edit name and level for Pebble' }).click();
  const teamEditForm = pebbleCard.locator('.pokemon-instance-edit-form');
  await expect(teamEditForm.getByRole('spinbutton', { name: 'Level for Geodude' })).toHaveValue('');
  await teamEditForm.getByRole('spinbutton', { name: 'Level for Geodude' }).fill('35');
  await teamEditForm.getByRole('button', { name: 'Save' }).click();
  await expect(pebbleCard.locator('.team-detail-member-level-summary')).toHaveText('Lv. 35');
  await page.getByRole('tab', { name: 'Advantage' }).click();
  await expect(page.locator('.team-counter-opponent-name')).toHaveText(['Blaze', 'Pebble', 'Needle']);
  await expect(page.locator('.team-counter-recommendation-name')).toHaveText(['Shell', 'Sprout', 'Sprout']);
  await expect(page.locator('.team-counter-result')).toHaveText([
    'Type advantage +2 · Lv. 30',
    'Type advantage +2 · Lv. 46',
    'Type disadvantage -1 · Lv. 46'
  ]);
  const blazeMatchup = page.locator('.team-counter-matchup').filter({ hasText: 'Blaze' });
  await blazeMatchup.getByRole('button', { name: 'Show 2 alternatives' }).click();
  await expect(blazeMatchup.locator('.team-counter-recommendation-name')).toHaveText(['Shell', 'Tide', 'Sprout']);
  await expect(blazeMatchup.locator('.team-counter-label')).toHaveText(['Against', 'Top matchup', 'Alternative 2', 'Alternative 3']);
  await blazeMatchup.getByRole('button', { name: 'Show top only' }).click();
  await expect(blazeMatchup.locator('.team-counter-recommendation-name')).toHaveText('Shell');

  await page.getByRole('link', { name: 'Progress' }).click();
  await expect(page).toHaveURL(/#progress$/);
  await page.getByRole('link', { name: 'Teams' }).click();
  await expectOwnedPokemon(page);

  await page.reload();
  await expectOwnedPokemon(page);
  await page.getByRole('tab', { name: 'Teams' }).click();
  await expectTeams(page);
  expect(pageErrors).toEqual([]);
});

test('the installed shell starts offline', async ({ browserName, context, page }) => {
  test.skip(browserName !== 'chromium', 'The navigation regression runs in WebKit; the offline service-worker assertion runs once in Chromium.');
  await page.goto('/pokemon/#my-pokemon');
  await expect(page.locator('.owned-pokemon-page')).toBeVisible();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; return true; });
  await expect.poll(() => page.evaluate(async () => {
    const names = await caches.keys();
    return names.some(name => name.startsWith('pokemon-type-trainer-'));
  })).toBe(true);

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.owned-pokemon-page')).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});
