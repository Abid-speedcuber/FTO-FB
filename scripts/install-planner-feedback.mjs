import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), version = '20261223000000',
  name = 'fb_planner_feedback', file = `${version}_${name}.sql`, source = await readFile(resolve(root, 'supabase/migrations', file), 'utf8'),
  target = resolve(root, '../ftoers/supabase/migrations', file), applyFile = resolve(root, '.local/planner-feedback-apply.sql');
await mkdir(resolve(root, '.local'), { recursive: true });
await writeFile(applyFile, `begin;\n${source}\ninsert into supabase_migrations.schema_migrations(version, name, statements) values ('${version}', '${name}', array[$planner_migration$${source}$planner_migration$]);\ncommit;\n`);
console.log('Project: ftoers (nwcngiivvlprzdfelyad). New private feedback table and three authenticated RPCs.');
console.log('Migration:', target);
console.log('SQL:', applyFile);
if (!process.argv.includes('--apply')) process.exit(0);
try {
  const existing = await readFile(target, 'utf8');
  if (existing !== source) throw new Error('A different migration already exists at the destination.');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  await writeFile(target, source, { flag: 'wx' });
}
const cli = process.argv.find((arg) => arg.startsWith('--cli='))?.slice(6) ?? 'supabase';
const result = spawnSync(cli, ['db', 'query', '--remote=nwcngiivvlprzdfelyad', '--file', applyFile, '--yes', '--output', 'json'], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
