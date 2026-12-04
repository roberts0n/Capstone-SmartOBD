const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

// cargo solo las definiciones puras, sin iniciar react native ni bluetooth
require.extensions['.ts'] = (modulo, archivo) => {
  const fuente = fs.readFileSync(archivo, 'utf8');
  modulo._compile(
    ts.transpileModule(fuente, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
    archivo,
  );
};
const raiz = path.resolve(__dirname, '..');
const { CATALOGO_PIDS_MODE_01 } = require(path.join(
  raiz,
  'src/obd/CatalogoPidsMode01.ts',
));
const catalogo = CATALOGO_PIDS_MODE_01.filter(
  p => p.tipoValor === 'numero' && p.comando !== '015B',
).map(p => ({ pid: p.comando, nombre: p.nombre, unidad: p.unidadNumerica }));
const destino = path.join(
  raiz,
  'supabase/functions/_shared/LecturasActualesObd.ts',
);
const fuente = fs.readFileSync(destino, 'utf8');
const actualizada = fuente.replace(
  /export const LECTURAS_ACTUALES_OBD: readonly DefinicionLecturaActual\[\] = [\s\S]*?;\n/,
  `export const LECTURAS_ACTUALES_OBD: readonly DefinicionLecturaActual[] = ${JSON.stringify(
    catalogo,
    null,
    2,
  )};\n`,
);
if (fuente === actualizada && !catalogo.length)
  throw new Error('El catalogo numerico esta vacio.');
fs.writeFileSync(destino, actualizada);
process.stdout.write(
  `Catalogo compartido: ${catalogo.length} lecturas numericas.\n`,
);
