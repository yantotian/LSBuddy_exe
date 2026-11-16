'use strict';

module.exports = {
  id: '0004_knowledge_module',
  name: 'Add Knowledge module to role permissions',
  up(db) {
    const roles = db.prepare('SELECT id, name FROM roles').all();
    const insertPerm = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, module) VALUES (?,?)');
    for (const role of roles) {
      // Admin roles (system super admin) get everything.
      if (role.name === 'Super Administrator') {
        insertPerm.run(role.id, 'knowledge');
      } else {
        // Student and other non-admin roles get knowledge by default.
        insertPerm.run(role.id, 'knowledge');
      }
    }
  },
};