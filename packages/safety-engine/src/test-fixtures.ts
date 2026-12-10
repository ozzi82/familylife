/**
 * SYNTHETIC TEST FIXTURES. Not reviewed food data and never loaded outside tests.
 * Mappings follow the scenarios named in CLAUDE.md (walnut pesto, almond flour, marzipan,
 * tahini, whey, mayonnaise, peanut versus tree nut, unknown dressing).
 */
import type { DinerSafetyProfile } from '@familylife/shared';
import type {
  AllergenEvidenceRow,
  AllergenOntologySnapshot,
  IngredientCatalogSnapshot,
  IngredientVersionSnapshot,
} from './catalog';

export const MAJOR = [
  'milk',
  'egg',
  'fish',
  'crustacean_shellfish',
  'tree_nuts',
  'peanut',
  'wheat',
  'soy',
  'sesame',
] as const;
export const SPECIFIC = ['walnut', 'almond'] as const;
const ALL_ALLERGENS = [...MAJOR, ...SPECIFIC];

export const ontology: AllergenOntologySnapshot = {
  allergenIds: ALL_ALLERGENS,
  aliases: { 'sesame seeds': 'sesame', walnuts: 'walnut', 'cow milk': 'milk' },
  memberOf: { walnut: ['tree_nuts'], almond: ['tree_nuts'] },
};

const versions: Record<string, IngredientVersionSnapshot> = {};
const evidenceRows: AllergenEvidenceRow[] = [];

function leaf(
  id: string,
  present: readonly string[] = [],
  categories: readonly string[] = [],
): string {
  versions[id] = {
    id,
    ingredientId: `ing:${id.replace(/^v:/, '').replace(/@\d+$/, '')}`,
    version: 1,
    kind: 'leaf',
    reviewStatus: 'approved',
    compositionKnown: true,
    categories,
    formulationRef: null,
    components: [],
  };
  for (const allergenId of ALL_ALLERGENS) {
    evidenceRows.push({
      id: `ev:${id}:${allergenId}`,
      version: '1',
      ingredientVersionId: id,
      allergenId,
      basis: 'INHERENT',
      state: present.includes(allergenId) ? 'PRESENT' : 'NO_KNOWN_PRESENCE',
      reviewStatus: 'approved',
      stale: false,
    });
  }
  return id;
}

function compound(
  id: string,
  components: readonly (string | { id: string; optional: boolean })[],
  compositionKnown = true,
): string {
  versions[id] = {
    id,
    ingredientId: `ing:${id.replace(/^v:/, '').replace(/@\d+$/, '')}`,
    version: 1,
    kind: 'compound',
    reviewStatus: 'approved',
    compositionKnown,
    categories: [],
    formulationRef: null,
    components: components.map((c) =>
      typeof c === 'string'
        ? { ingredientVersionId: c, quantityGrams: 10, optional: false }
        : { ingredientVersionId: c.id, quantityGrams: 5, optional: c.optional },
    ),
  };
  return id;
}

export const I = {
  walnut: leaf('v:walnut@1', ['walnut', 'tree_nuts']),
  basil: leaf('v:basil@1'),
  oliveOil: leaf('v:olive_oil@1'),
  parmesan: leaf('v:parmesan@1', ['milk']),
  garlic: leaf('v:garlic@1'),
  groundAlmond: leaf('v:ground_almond@1', ['almond', 'tree_nuts']),
  almondFlour: leaf('v:almond_flour@1', ['almond', 'tree_nuts']),
  sugar: leaf('v:sugar@1'),
  tahini: leaf('v:tahini@1', ['sesame']),
  chickpeas: leaf('v:chickpeas@1'),
  whey: leaf('v:whey@1', ['milk']),
  eggYolk: leaf('v:egg_yolk@1', ['egg']),
  lemon: leaf('v:lemon_juice@1'),
  potato: leaf('v:potato@1'),
  peanut: leaf('v:peanut@1', ['peanut']),
  rice: leaf('v:rice@1'),
  chicken: leaf('v:chicken@1', [], ['meat', 'poultry']),
  mushroom: leaf('v:mushroom@1', [], ['mushroom']),
  pasta: leaf('v:pasta@1', ['wheat']),
} as const;

export const C = {
  walnutPesto: compound('v:walnut_pesto@1', [I.walnut, I.basil, I.oliveOil, I.parmesan, I.garlic]),
  genericPesto: compound('v:pesto_generic@1', [], false),
  genericDressing: compound('v:dressing_generic@1', [], false),
  genericGranola: compound('v:granola_generic@1', [], false),
  marzipan: compound('v:marzipan@1', [I.groundAlmond, I.sugar]),
  hummus: compound('v:hummus@1', [I.chickpeas, I.tahini, I.lemon, I.oliveOil]),
  mayonnaise: compound('v:mayonnaise@1', [I.eggYolk, I.oliveOil, I.lemon]),
  potatoSalad: compound('v:potato_salad@1', [I.potato, 'v:mayonnaise@1']),
  satay: compound('v:satay_sauce@1', [I.peanut, I.garlic]),
  riceBowlWithGarnish: compound('v:rice_bowl@1', [
    I.rice,
    I.chicken,
    { id: I.walnut, optional: true },
  ]),
  mushroomRisotto: compound('v:mushroom_risotto@1', [I.rice, I.mushroom, I.parmesan]),
} as const;

export const catalog: IngredientCatalogSnapshot = { versions };
export const evidence: readonly AllergenEvidenceRow[] = evidenceRows;

export function diner(
  memberId: string,
  overrides: Partial<Omit<DinerSafetyProfile, 'kind'>> = {},
): DinerSafetyProfile {
  return {
    kind: 'adult',
    memberId,
    householdId: 'hh-synthetic',
    profileVersion: `${memberId}-v1`,
    screening: {
      completed: true,
      confirmedBy: memberId,
      confirmedAt: '2026-12-10T08:00:00.000Z',
      conflicting: false,
    },
    allergyStatus: 'NONE_REPORTED',
    allergenIds: [],
    customAllergens: [],
    ambiguousDeclarations: [],
    medicalRestrictions: [],
    exclusions: [],
    ...overrides,
  } as DinerSafetyProfile;
}
