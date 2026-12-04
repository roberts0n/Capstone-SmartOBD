import React, { memo, useMemo } from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
} from 'react-native';
import { useEstilosTematicos } from '../tema/tokensTema';

interface BloqueMensaje {
  tipo: 'parrafo' | 'titulo' | 'lista' | 'codigo';
  texto: string;
  prefijo?: string;
}

function separarBloques(contenido: string): BloqueMensaje[] {
  const lineas = contenido.replace(/\r\n?/g, '\n').split('\n');
  const bloques: BloqueMensaje[] = [];
  let parrafo: string[] = [];
  function cerrarParrafo() {
    if (parrafo.length) {
      bloques.push({ tipo: 'parrafo', texto: parrafo.join('\n') });
      parrafo = [];
    }
  }
  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i];
    const cerco = linea.trim().match(/^(`{3,}|~{3,})[^`~]*$/);
    if (cerco) {
      cerrarParrafo();
      const codigo: string[] = [];
      while (i + 1 < lineas.length) {
        i++;
        if (lineas[i].trim() === cerco[1]) break;
        codigo.push(lineas[i]);
      }
      bloques.push({ tipo: 'codigo', texto: codigo.join('\n') });
      continue;
    }
    if (!linea.trim()) {
      cerrarParrafo();
      continue;
    }
    const titulo = linea.match(/^ {0,3}#{1,6}\s+(.+?)\s*#*$/);
    const lista = linea.match(/^\s*(?:[-+*]\s+|([0-9]+)[.)]\s+)(.+)$/);
    if (titulo || lista) {
      cerrarParrafo();
      bloques.push(
        titulo
          ? { tipo: 'titulo', texto: titulo[1] }
          : {
              tipo: 'lista',
              texto: lista![2],
              prefijo: lista![1] ? `${lista![1]}. ` : '• ',
            },
      );
    } else if (
      /^\s{2,}\S/.test(linea) &&
      bloques.at(-1)?.tipo === 'lista' &&
      !parrafo.length
    ) {
      bloques[bloques.length - 1].texto += `\n${linea.trim()}`;
    } else {
      parrafo.push(linea);
    }
  }
  cerrarParrafo();
  return bloques;
}

function textoConFormato(texto: string, estilos: typeof estilosBase) {
  // solo interpreto formato basico; nunca ejecuto html ni convierto enlaces en acciones
  const patron =
    /\\([\\*_`])|`([^`\n]+)`|\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*|_([^_\n]+)_/g;
  const partes: React.ReactNode[] = [];
  let desde = 0;
  for (const coincidencia of texto.matchAll(patron)) {
    const inicio = coincidencia.index!;
    if (inicio > desde) partes.push(texto.slice(desde, inicio));
    const [
      ,
      literal,
      codigo,
      fuerte,
      fuerteAlternativo,
      enfasis,
      enfasisAlternativo,
    ] = coincidencia;
    if (literal) partes.push(literal);
    else {
      partes.push(
        <Text
          key={inicio}
          style={
            codigo !== undefined
              ? estilos.codigoEnLinea
              : fuerte !== undefined || fuerteAlternativo !== undefined
              ? estilos.negrita
              : estilos.enfasis
          }
        >
          {codigo ??
            fuerte ??
            fuerteAlternativo ??
            enfasis ??
            enfasisAlternativo}
        </Text>,
      );
    }
    desde = inicio + coincidencia[0].length;
  }
  if (desde < texto.length) partes.push(texto.slice(desde));
  return partes;
}

export const ContenidoMensajeChatbot = memo(function ContenidoFormateado({
  contenido,
  estiloTexto,
}: {
  contenido: string;
  estiloTexto: StyleProp<TextStyle>;
}) {
  const estilos = useEstilosTematicos(estilosBase);
  const bloques = useMemo(() => separarBloques(contenido), [contenido]);
  return (
    <View style={estilos.contenido}>
      {bloques.map((bloque, indice) => (
        <Text
          key={indice}
          selectable
          style={[
            estiloTexto,
            bloque.tipo === 'titulo' && estilos.negrita,
            bloque.tipo === 'codigo' && estilos.codigo,
          ]}
        >
          {bloque.prefijo}
          {bloque.tipo === 'codigo'
            ? bloque.texto
            : textoConFormato(bloque.texto, estilos)}
        </Text>
      ))}
    </View>
  );
});

const estilosBase = StyleSheet.create({
  contenido: { gap: 10 },
  negrita: { fontWeight: '700' },
  enfasis: { fontStyle: 'italic' },
  codigoEnLinea: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  codigo: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 13,
    backgroundColor: '#202023',
    padding: 10,
    borderRadius: 8,
  },
});
