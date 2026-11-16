'use strict';

const MODULES = [
  'dashboard', 'subjects', 'digests', 'flashcards', 'recitation', 'notes',
  'tasks', 'exams', 'library', 'citations', 'knowledge', 'settings', 'admin', 'roles',
];

module.exports = {
  id: '0003_roles_approval',
  name: 'User roles, permissions, and registration approval',
  up(db) {
    // users: approval status + assigned role
    const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
    if (!userCols.includes('approval_status')) {
      db.exec("ALTER TABLE users ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'");
    }
    if (!userCols.includes('role_id')) {
      db.exec('ALTER TABLE users ADD COLUMN role_id TEXT');
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS roles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        description TEXT,
        is_system INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS role_permissions (
        role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        module TEXT NOT NULL,
        PRIMARY KEY (role_id, module)
      );
    `);

    const now = () => new Date().toISOString();
    const crypto = require('crypto');
    const uuid = () => crypto.randomUUID();

    // Seed system roles if missing
    const superRoleName = 'Super Administrator';
    const studentRoleName = 'Student';

    let superRole = db.prepare('SELECT * FROM roles WHERE name = ?').get(superRoleName);
    if (!superRole) {
      const id = uuid();
      db.prepare('INSERT INTO roles (id, name, description, is_system, created_at, updated_at) VALUES (?,?,?,?,?,?)')
        .run(id, superRoleName, 'Full access to every module and user management.', 1, now(), now());
      superRole = { id };
    }
    let studentRole = db.prepare('SELECT * FROM roles WHERE name = ?').get(studentRoleName);
    if (!studentRole) {
      const id = uuid();
      db.prepare('INSERT INTO roles (id, name, description, is_system, created_at, updated_at) VALUES (?,?,?,?,?,?)')
        .run(id, studentRoleName, 'Default access for registered law students.', 1, now(), now());
      studentRole = { id };
    }

    // Permissions: super admin gets all modules
    const insertPerm = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, module) VALUES (?,?)');
    for (const m of MODULES) insertPerm.run(superRole.id, m);
    // Student gets all except admin/roles
    for (const m of MODULES) {
      if (m !== 'admin' && m !== 'roles') insertPerm.run(studentRole.id, m);
    }

    // Assign existing users: super admins -> super role, others -> student role
    db.prepare("UPDATE users SET role_id = ? WHERE role = 1 AND (role_id IS NULL OR role_id = '')").run(superRole.id);
    db.prepare("UPDATE users SET role_id = ? WHERE (role IS NULL OR role = 0) AND (role_id IS NULL OR role_id = '')").run(studentRole.id);

    // Existing pending? ensure approved
    db.prepare("UPDATE users SET approval_status = 'approved' WHERE approval_status IS NULL OR approval_status = ''").run();
  },
};