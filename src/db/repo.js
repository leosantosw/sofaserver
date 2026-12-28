'use strict';

const { createItems } = require('./items');
const { createWorks } = require('./works');
const { createSettings } = require('./settings');
const { createSearch } = require('./search');
const { createUnmatched } = require('./unmatched');
const { createState } = require('./state');
const { createDebridCache } = require('./debridCache');
const { createSeeds } = require('./seeds');
const { createDataVersion } = require('./dataVersion');
const { createEpisodeSegments } = require('./episodeSegments');

/**
 * Uma fachada sobre as duas entidades: `item` e a copia que veio do tracker,
 * `work` e a obra em si. Cada tabela mora no seu modulo.
 */
const createRepo = (db) => {
  const { dataVersion, outsideCatalog } = createDataVersion(db);
  return {
    ...createItems(db),
    ...createWorks(db),
    ...createSettings(db),
    ...createSearch(db),
    ...createUnmatched(db),
    ...createState(db),
    ...createDebridCache(db),
    ...createSeeds(db),
    ...createEpisodeSegments(db, outsideCatalog),
    dataVersion,
  };
};

module.exports = { createRepo };
