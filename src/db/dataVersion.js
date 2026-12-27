'use strict';

function createDataVersion(db) {
  const others = db.prepare('PRAGMA data_version');
  const own = db.prepare('SELECT total_changes() AS total');

  return () => `${others.get().data_version}:${own.get().total}`;
}

module.exports = { createDataVersion };
