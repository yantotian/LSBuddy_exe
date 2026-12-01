'use strict';

module.exports = {
  id: '0010_bar_questions_module',
  name: 'Add Bar Questions module to role permissions',
  up(db) {
    const roles = db.prepare('SELECT id, name FROM roles').all();
    const insertPerm = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, module) VALUES (?,?)');
    for (const role of roles) {
      insertPerm.run(role.id, 'bar_questions');
    }
  },
};
