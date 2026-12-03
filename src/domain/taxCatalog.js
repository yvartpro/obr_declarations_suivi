/**
 * Catalogue fiscal central.
 *
 * Ce module est volontairement pur (aucun accès base de données) afin que
 * les règles puissent être testées isolément et réutilisées par le seeder,
 * le service de planification et l'interface des règles fiscales.
 *
 * Les mentions « à vérifier » et « hypothèse » proviennent de l'application
 * d'origine et ne doivent pas être transformées silencieusement en règles
 * confirmées.
 */

export const TAX_VERIFICATION = Object.freeze({
  CONFIRMED: 'confirmed',
  VERIFY: 'verify',
  ASSUMPTION: 'assumption'
});

export const TAX_FREQUENCY = Object.freeze({
  MONTHLY: 'monthly',
  QUARTERLY: 'quarterly',
  ANNUAL: 'annual',
  PROVISIONAL: 'provisional',
  NONE: 'none'
});

export const OFFICIAL_SOURCES = Object.freeze([
  {
    label: 'OBR — questions fréquentes (dates fiscales)',
    url: 'https://www.obr.bi/index.php/faqs'
  },
  {
    label: 'OBR — prorogation du 2e acompte au 10 octobre 2026',
    url: 'https://obr.bi/index.php/en/communiques/2625-communique-prorogation-du-delai-de-paiement-des-acomptes-previsionnels-au-10-10-2026'
  },
  {
    label: 'OBR — communiqués (impôt foncier à partir du 1er juillet 2026)',
    url: 'https://obr.bi/index.php/communiques?start=16'
  },
  {
    label: 'OBR — informations de base pour les contribuables',
    url: 'https://www.obr.bi/images/PDF/Depliant_Info_de_base_FR_final_site.pdf'
  }
]);

export const TAX_GENERAL_NOTES = Object.freeze([
  "La déclaration reste obligatoire même sans revenu ni activité ; l'oubli est passible d'amendes. Tout début, changement ou arrêt d'activité se signale à l'administration dans les 15 jours.",
  "L'OBR proroge parfois une date par communiqué. Vérifiez la page des communiqués avant chaque échéance, puis citez l'article de loi applicable dans vos courriers (loi relative aux procédures fiscales, loi sur l'impôt sur le revenu, loi TVA, loi budgétaire 2026/2027).",
  "Une échéance qui tombe un jour non ouvrable n'est pas décalée dans cette application."
]);

/**
 * @typedef {Object} TaxDefinition
 * @property {string} code
 * @property {string} label
 * @property {string} description
 * @property {string} frequency
 * @property {string} scheduleType
 * @property {string} deadlineSummary
 * @property {string} notes
 * @property {string} verificationStatus
 * @property {string} sourceUrl
 * @property {boolean} paymentRequired
 * @property {number} sortOrder
 */

/** @type {ReadonlyArray<TaxDefinition>} */
export const TAX_CATALOG = Object.freeze([
  {
    code: 'TVA',
    label: 'TVA',
    description: 'Taxe sur la valeur ajoutée collectée le mois précédent.',
    frequency: TAX_FREQUENCY.MONTHLY,
    scheduleType: 'monthly',
    deadlineSummary: 'Le 15 du mois suivant (déclaration et paiement).',
    notes: '',
    verificationStatus: TAX_VERIFICATION.CONFIRMED,
    sourceUrl: OFFICIAL_SOURCES[0].url,
    paymentRequired: true,
    sortOrder: 10
  },
  {
    code: 'IRE',
    label: 'IRE',
    description: "Impôt sur les revenus d'emplois perçus le mois précédent.",
    frequency: TAX_FREQUENCY.MONTHLY,
    scheduleType: 'monthly',
    deadlineSummary: 'Le 15 du mois suivant.',
    notes: '',
    verificationStatus: TAX_VERIFICATION.CONFIRMED,
    sourceUrl: OFFICIAL_SOURCES[0].url,
    paymentRequired: true,
    sortOrder: 20
  },
  {
    code: 'TCH',
    label: 'TC hébergement',
    description:
      "Taxe de consommation collectée sur les services d'hébergement du mois précédent.",
    frequency: TAX_FREQUENCY.MONTHLY,
    scheduleType: 'monthly',
    deadlineSummary: 'Le 15 du mois suivant, comme la TVA.',
    notes:
      "La taxe de consommation des autres produits se déclare par quinzaine (le 5 et le 20) : aucun contribuable suivi n'y est assujetti.",
    verificationStatus: TAX_VERIFICATION.CONFIRMED,
    sourceUrl: OFFICIAL_SOURCES[0].url,
    paymentRequired: true,
    sortOrder: 30
  },
  {
    code: 'IRPFT',
    label: 'IRPFT',
    description: 'Forfait trimestriel.',
    frequency: TAX_FREQUENCY.QUARTERLY,
    scheduleType: 'quarterly_irpft',
    deadlineSummary: '15 avril, 15 juillet, 15 octobre et 15 janvier.',
    notes:
      "Le 15 janvier pour le 4e trimestre est une hypothèse à confirmer dans la loi.",
    verificationStatus: TAX_VERIFICATION.ASSUMPTION,
    sourceUrl: OFFICIAL_SOURCES[0].url,
    paymentRequired: true,
    sortOrder: 40
  },
  {
    code: 'IRS',
    label: 'IRS',
    description: "Déclaration annuelle de l'impôt sur le revenu de l'exercice précédent.",
    frequency: TAX_FREQUENCY.ANNUAL,
    scheduleType: 'annual',
    deadlineSummary: 'Le 31 mars.',
    notes: '',
    verificationStatus: TAX_VERIFICATION.CONFIRMED,
    sourceUrl: OFFICIAL_SOURCES[0].url,
    paymentRequired: true,
    sortOrder: 50
  },
  {
    code: 'IRPP',
    label: 'IRPP',
    description: "Déclaration annuelle de l'impôt sur le revenu de l'exercice précédent.",
    frequency: TAX_FREQUENCY.ANNUAL,
    scheduleType: 'annual',
    deadlineSummary: 'Le 31 mars.',
    notes: '',
    verificationStatus: TAX_VERIFICATION.CONFIRMED,
    sourceUrl: OFFICIAL_SOURCES[0].url,
    paymentRequired: true,
    sortOrder: 60
  },
  {
    code: 'IRL',
    label: 'IRL',
    description: "Impôt sur les revenus locatifs de l'exercice précédent.",
    frequency: TAX_FREQUENCY.ANNUAL,
    scheduleType: 'annual',
    deadlineSummary: 'Le 31 mars.',
    notes: "À vérifier : une FAQ de l'OBR mentionne le 30 mars.",
    verificationStatus: TAX_VERIFICATION.VERIFY,
    sourceUrl: OFFICIAL_SOURCES[0].url,
    paymentRequired: true,
    sortOrder: 70
  },
  {
    code: 'IM',
    label: 'IM',
    description: 'Impôt minimum.',
    frequency: TAX_FREQUENCY.ANNUAL,
    scheduleType: 'annual',
    deadlineSummary: '31 mars, avec la déclaration annuelle.',
    notes: 'Hypothèse à confirmer dans la loi.',
    verificationStatus: TAX_VERIFICATION.ASSUMPTION,
    sourceUrl: OFFICIAL_SOURCES[0].url,
    paymentRequired: true,
    sortOrder: 80
  },
  {
    code: 'AIRS',
    label: 'Acompte IRS',
    description: 'Acompte provisionnel IRS.',
    frequency: TAX_FREQUENCY.PROVISIONAL,
    scheduleType: 'provisional',
    deadlineSummary: '30 juin, 30 septembre et 31 décembre.',
    notes:
      "En 2026, le 2e acompte a été prorogé au 10 octobre par communiqué.",
    verificationStatus: TAX_VERIFICATION.CONFIRMED,
    sourceUrl: OFFICIAL_SOURCES[1].url,
    paymentRequired: true,
    sortOrder: 90
  },
  {
    code: 'AIRPP',
    label: 'Acompte IRPP',
    description: 'Acompte provisionnel IRPP.',
    frequency: TAX_FREQUENCY.PROVISIONAL,
    scheduleType: 'provisional',
    deadlineSummary: '30 juin, 30 septembre et 31 décembre.',
    notes:
      "En 2026, le 2e acompte a été prorogé au 10 octobre par communiqué.",
    verificationStatus: TAX_VERIFICATION.CONFIRMED,
    sourceUrl: OFFICIAL_SOURCES[1].url,
    paymentRequired: true,
    sortOrder: 100
  },
  {
    code: 'AIL',
    label: 'Acompte IRL',
    description:
      "Acompte provisionnel IRL (noté « Acompte IL » dans la liste d'origine).",
    frequency: TAX_FREQUENCY.PROVISIONAL,
    scheduleType: 'provisional',
    deadlineSummary: '30 juin, 30 septembre et 31 décembre.',
    notes:
      "En 2026, le 2e acompte a été prorogé au 10 octobre par communiqué.",
    verificationStatus: TAX_VERIFICATION.CONFIRMED,
    sourceUrl: OFFICIAL_SOURCES[1].url,
    paymentRequired: true,
    sortOrder: 110
  },
  {
    code: 'IF',
    label: 'IF',
    description:
      "Impôt foncier. Depuis le 1er juillet 2026, il se déclare à l'OBR et se paie sur les comptes du Receveur des impôts.",
    frequency: TAX_FREQUENCY.NONE,
    scheduleType: 'none',
    deadlineSummary:
      "Aucune date limite annuelle confirmée : l'IF n'apparaît pas dans l'échéancier.",
    notes:
      "Les publications consultées ne donnent pas de date limite annuelle. Règle à vérifier avant toute planification.",
    verificationStatus: TAX_VERIFICATION.VERIFY,
    sourceUrl: OFFICIAL_SOURCES[2].url,
    paymentRequired: true,
    sortOrder: 120
  }
]);

export const TAX_BY_CODE = Object.freeze(
  Object.fromEntries(TAX_CATALOG.map((tax) => [tax.code, Object.freeze({ ...tax })]))
);

export const TAX_CODES_IN_ORDER = Object.freeze(
  [...TAX_CATALOG].sort((a, b) => a.sortOrder - b.sortOrder).map((tax) => tax.code)
);

export const FRENCH_MONTHS = Object.freeze([
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre'
]);

export function taxLabel(code) {
  return TAX_BY_CODE[code]?.label ?? code;
}
