'use strict';

function createDataVersion(db) {
  const others = db.prepare('PRAGMA data_version');
  const own = db.prepare('SELECT total_changes() AS total');
  const ownChanges = () => own.get().total;
  let ignored = 0;

  const dataVersion = () => `${others.get().data_version}:${ownChanges() - ignored}`;

  function outsideCatalog(write) {
    const before = ownChanges();
    try {
      return write();
    } finally {
      ignored += ownChanges() - before;
    }
  }

  return { dataVersion, outsideCatalog };
}

module.exports = { createDataVersion };
