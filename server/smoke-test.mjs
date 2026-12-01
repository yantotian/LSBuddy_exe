/* Integration smoke test for the LexStudious local backend. Run: node server/smoke-test.mjs */
const B = 'http://localhost:7777';
const out = [];
const j = async (r) => {
  try { return await r.json(); } catch { return null; }
};

// login
let r = await fetch(`${B}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'test.student@lawschool.edu.ph', password: 'PhilippineLaw2026!' }) });
const lg = await j(r);
out.push(`login: ${r.status} user=${lg.user.email}`);
const token = lg.session.access_token;
const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

// profiles
r = await fetch(`${B}/api/profiles?select=*&eq_id=${lg.user.id}&single=true`, { headers: H });
const prof = await j(r);
out.push(`profile: ${r.status} name=${prof.data?.full_name} law_school=${prof.data?.law_school} hide_empty=${prof.data?.hide_empty_sections}(${typeof prof.data?.hide_empty_sections})`);

// subjects
r = await fetch(`${B}/api/subjects`, { method: 'POST', headers: H, body: JSON.stringify({ user_id: lg.user.id, subject_name: 'Persons and Family Relations', course_code: 'PFR 101' }) });
let ins = await j(r);
const subjectId = ins.data[0].id;
out.push(`subject insert: ${r.status} ${ins.data[0].subject_name}`);

// order + in
r = await fetch(`${B}/api/subjects?select=id,subject_name&eq_user_id=${lg.user.id}&order=subject_name`, { headers: H });
const objs = await j(r);
out.push(`subjects in(): ${r.status} rows=${objs.data?.length}`);

// digest + children + embedded
r = await fetch(`${B}/api/case_digests`, { method: 'POST', headers: H, body: JSON.stringify({ user_id: lg.user.id, subject_id: subjectId, case_title: 'Oposa v. Factoran', gr_number: 'GR 101083', tags: ['env'], custom_sections: [{ title: 'Extra', content: 'x' }], status: 'completed' }) });
ins = await j(r);
const digestId = ins.data[0].id;
out.push(`digest insert: ${r.status} tags=${JSON.stringify(ins.data[0].tags)} custom=${JSON.stringify(ins.data[0].custom_sections)}`);
r = await fetch(`${B}/api/case_digest_issues`, { method: 'POST', headers: H, body: JSON.stringify([{ case_digest_id: digestId, issue_text: 'locus standi?', ruling_text: 'Yes', sort_order: 1 }, { case_digest_id: digestId, issue_text: 'citizen suit?', ruling_text: 'Allowed', sort_order: 2 }]) });
ins = await j(r);
out.push(`issues insert (array of 2): ${r.status} rows=${ins.data?.length}`);
r = await fetch(`${B}/api/case_digest_authorities`, { method: 'POST', headers: H, body: JSON.stringify({ case_digest_id: digestId, authority_title: 'Rule 3 §2', authority_type: 'procedural_rule', notes: 'citizen suits' }) });
ins = await j(r);
out.push(`authority insert: ${r.status} title=${ins.data?.[0]?.authority_title}`);
r = await fetch(`${B}/api/case_digests?select=*,case_digest_issues(*),case_digest_authorities(*)&eq_id=${digestId}&single=true`, { headers: H });
const emb = await j(r);
out.push(`embedded: issues=${emb.data?.case_digest_issues?.length} authorities=${emb.data?.case_digest_authorities?.length} tags=${JSON.stringify(emb.data?.tags)}`);

// foreign parent ownership guard: unrelated user id
r = await fetch(`${B}/api/case_digest_issues`, { method: 'POST', headers: H, body: JSON.stringify({ case_digest_id: '00000000-0000-0000-0000-000000000000', issue_text: 'x', ruling_text: 'y' }) });
const owned = await j(r);
out.push(`foreign-parent insert blocked: ${r.status} msg=${owned.error?.message}`);

// search
r = await fetch(`${B}/api/case_digests?select=id,case_title&eq_user_id=${lg.user.id}&or=${encodeURIComponent('case_title:ilike:%oposa%')}&or=${encodeURIComponent('gr_number:ilike:%101083%')}&limit=5`, { headers: H });
const sr = await j(r);
out.push(`or-search: hits=${sr.data?.length} title=${sr.data?.[0]?.case_title}`);
r = await fetch(`${B}/api/study_tasks?select=id,title&eq_user_id=${lg.user.id}&ilike_title=%25nonexistent%25`, { headers: H });
out.push(`ilike-no-match: ${r.status} rows=${(await j(r)).data?.length}`);

// flashcards leitner update
r = await fetch(`${B}/api/flashcards`, { method: 'POST', headers: H, body: JSON.stringify({ user_id: lg.user.id, subject_id: subjectId, deck_name: 'Codal Provisions', front_text: 'Art 176 — parental authority?', back_text: '...', leitner_box: 1 }) });
ins = await j(r);
const cardId = ins.data[0].id;
r = await fetch(`${B}/api/flashcards?eq_id=${cardId}`, { method: 'PATCH', headers: H, body: JSON.stringify({ leitner_box: 2, review_count: 3 }) });
ins = await j(r);
out.push(`flashcard leitner update: box=${ins.data?.[0]?.leitner_box} reviews=${ins.data?.[0]?.review_count}`);

// bar questions CRUD + subject embed
r = await fetch(`${B}/api/bar_questions`, { method: 'POST', headers: H, body: JSON.stringify({ user_id: lg.user.id, subject_id: subjectId, question_text: 'What is locus standi?', preferred_answer: 'A party must have a material interest in the case.', question_type: 'essay', difficulty: 'medium', notes: 'Political law' }) });
ins = await j(r);
const bqId = ins.data?.[0]?.id;
out.push(`bar_question insert: ${r.status} type=${ins.data?.[0]?.question_type} answer=${ins.data?.[0]?.preferred_answer?.slice(0, 20)}...`);
r = await fetch(`${B}/api/bar_questions?select=question_text,preferred_answer,subjects(subject_name)&eq_id=${bqId}&single=true`, { headers: H });
const bq = await j(r);
out.push(`bar_question embed: ${r.status} subject=${bq.data?.subjects?.subject_name}`);
r = await fetch(`${B}/api/bar_questions?eq_id=${bqId}`, { method: 'PATCH', headers: H, body: JSON.stringify({ difficulty: 'hard', preferred_answer: 'Standing requires personal and substantial interest.' }) });
ins = await j(r);
out.push(`bar_question update: ${r.status} difficulty=${ins.data?.[0]?.difficulty}`);

// storage round trip
const fd = new FormData();
fd.append('file', new Blob(['hello attachment'], { type: 'text/plain' }), 'notes.txt');
r = await fetch(`${B}/api/storage/study_attachments?path=${lg.user.id}/notes.txt&upsert=true`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
ins = await j(r);
out.push(`storage upload: ${r.status} path=${ins.data?.path}`);
r = await fetch(`${B}/api/storage/study_attachments/${lg.user.id}/notes.txt`, { headers: { Authorization: `Bearer ${token}` } });
out.push(`storage read: ${r.status} body=${await r.text()}`);
// other-tenant read blocked by token-less access
r = await fetch(`${B}/api/storage/study_attachments/${lg.user.id}/notes.txt`);
out.push(`storage unauthenticated read blocked: ${r.status}`);

// cleanup cascade
r = await fetch(`${B}/api/subjects?eq_id=${subjectId}`, { method: 'DELETE', headers: H });
out.push(`delete subject: ${r.status}`);
r = await fetch(`${B}/api/case_digests?eq_id=${digestId}`, { method: 'DELETE', headers: H });
out.push(`delete digest: ${r.status}`);
r = await fetch(`${B}/api/case_digest_issues?select=*&eq_case_digest_id=${digestId}`, { headers: H });
out.push(`orphan child rows (want 0): ${(await j(r)).data?.length}`);
if (typeof bqId !== 'undefined' && bqId) {
  r = await fetch(`${B}/api/bar_questions?eq_id=${bqId}`, { method: 'DELETE', headers: H });
  out.push(`delete bar_question: ${r.status}`);
}

console.log(out.join('\n'));
