'use strict';

module.exports = {
  id: '0007_case_digest_pdf_path',
  name: 'Add pdf_path to case_digests',
  up(db) {
    try {
      db.exec('ALTER TABLE case_digests ADD COLUMN pdf_path TEXT;');
    } catch (err) {
      // Column may already exist; ignore.
    }
  },
};
