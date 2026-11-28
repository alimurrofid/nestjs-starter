import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  collectOpenApiLintProblems,
  type OpenApiDocumentLike,
} from '../common/swagger/contract-rules.js';
import { RESPONSE_SCHEMAS } from '../common/swagger/openapi.models.js';

function main(): void {
  const file = join(import.meta.dirname, '..', '..', 'contract', 'openapi.json');
  const document = JSON.parse(readFileSync(file, 'utf8')) as OpenApiDocumentLike;

  const problems = collectOpenApiLintProblems(
    document,
    Object.keys(RESPONSE_SCHEMAS),
  );

  if (problems.length > 0) {
    console.error(`OpenAPI lint gagal (${problems.length} masalah):`);
    for (const problem of problems) console.error(` - ${problem}`);
    process.exit(1);
  }

  let operationCount = 0;
  for (const pathItem of Object.values(document.paths)) {
    for (const value of Object.values(pathItem)) {
      if (value?.operationId) operationCount += 1;
    }
  }
  const schemaCount = Object.keys(document.components?.schemas ?? {}).length;

  console.log(`OpenAPI valid: ${operationCount} operasi, ${schemaCount} schema.`);
}

main();
