'use strict';

module.exports = {
  id: '0002_users_role',
  name: 'Add users.role column',
  up(db) {
    const cols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    if (!cols.includes('role')) {
      db.exec("ALTER TABLE users ADD COLUMN role INTEGER NOT NULL DEFAULT 0");
    }
  },
};
