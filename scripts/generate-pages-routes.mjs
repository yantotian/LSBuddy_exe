import fs from 'node:fs';
import path from 'node:path';

const routes = [
  'login',
  'admin',
  'roles',
  'subjects',
  'digests',
  'digests/new',
  'notes',
  'tasks',
  'exams',
  'citations',
  'bar-questions',
  'knowledge',
  'library',
  'flashcards',
  'recitation',
  'settings',
];

const indexHtml = fs.readFileSync('dist/index.html', 'utf8');
fs.writeFileSync('dist/404.html', indexHtml);

for (const route of routes) {
  const directory = path.join('dist', ...route.split('/'));
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'index.html'), indexHtml);
}

console.log(JSON.stringify({ routes: routes.length, fallback: 'dist/404.html' }));
