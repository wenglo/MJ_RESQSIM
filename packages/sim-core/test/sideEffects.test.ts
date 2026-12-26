/**
 * package.json declares "sideEffects": false so that pages load only the parts of the core they use.
 * That holds only while no module does anything on import: top level may contain declarations, nothing else.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const src = join(import.meta.dirname, '../src');
const DECLARATIONS = new Set([
  ts.SyntaxKind.ImportDeclaration, ts.SyntaxKind.ExportDeclaration, ts.SyntaxKind.InterfaceDeclaration, ts.SyntaxKind.TypeAliasDeclaration,
  ts.SyntaxKind.FunctionDeclaration, ts.SyntaxKind.ClassDeclaration, ts.SyntaxKind.EnumDeclaration, ts.SyntaxKind.VariableStatement,
]);
const isBareImport = (s: ts.Statement) => ts.isImportDeclaration(s) && !s.importClause;

it('sim-core modules only declare things at top level (package.json: sideEffects false)', () => {
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  const found = files.flatMap((f) => ts.createSourceFile(f, readFileSync(join(src, f), 'utf8'), ts.ScriptTarget.Latest).statements
    .filter((s) => !DECLARATIONS.has(s.kind) || isBareImport(s)).map((s) => `${f}: ${ts.SyntaxKind[s.kind]}`));
  expect(files.length).toBeGreaterThan(10);
  expect(found).toEqual([]);
});
