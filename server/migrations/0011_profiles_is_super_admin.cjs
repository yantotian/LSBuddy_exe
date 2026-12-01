'use strict';

module.exports = {
  id: '0011_profiles_is_super_admin',
  name: 'Add profiles.is_super_admin for admin role changes',
  up(db) {
    const cols = db.prepare('PRAGMA table_info(profiles)').all().map((c) => c.name);
    if (!cols.includes('is_super_admin')) {
      db.exec('ALTER TABLE profiles ADD COLUMN is_super_admin INTEGER NOT NULL DEFAULT 0');
    }
    if (!cols.includes('role_id')) {
      db.exec('ALTER TABLE profiles ADD COLUMN role_id TEXT');
    }
    if (!cols.includes('approval_status')) {
      db.exec("ALTER TABLE profiles ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'");
    }

    // Mirror users.role → profiles.is_super_admin / role_id / approval_status.
    db.exec(`
      UPDATE profiles SET
        is_super_admin = COALESCE((SELECT u.role FROM users u WHERE u.id = profiles.id), 0),
        role_id = COALESCE((SELECT u.role_id FROM users u WHERE u.id = profiles.id), role_id),
        approval_status = COALESCE((SELECT u.approval_status FROM users u WHERE u.id = profiles.id), approval_status)
      WHERE EXISTS (SELECT 1 FROM users u WHERE u.id = profiles.id);
    `);
    // Ensure every user has a profile row so admin_update_user can find them.
    db.exec(`
      INSERT OR IGNORE INTO profiles (id, full_name, email, is_super_admin, role_id, approval_status, created_at, updated_at)
      SELECT u.id,
             json_extract(u.raw_user_meta_data, '$.full_name'),
             u.email,
             u.role,
             u.role_id,
             COALESCE(u.approval_status, 'approved'),
             u.created_at,
             u.updated_at
      FROM users u;
    `);
  },
};
