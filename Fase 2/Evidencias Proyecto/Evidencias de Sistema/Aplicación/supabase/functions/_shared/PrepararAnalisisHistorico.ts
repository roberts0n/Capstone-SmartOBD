export interface ReferenciaHistoricoChatbot {
  id: string;
  titulo: string | null;
  inicio: string;
  duracionRealMs: number;
}
export interface HistoricoGuardadoChatbot {
  id: string;
  caso_id: string;
  taller_id: string;
  titulo: string | null;
  inicio: string;
  duracion_real_ms: number;
  estado: string;
  motivo_fin: string;
  series: unknown;
}
interface Punto {
  tiempoMs: number;
  valor: number | null;
}
interface Serie {
  pidCodigo: string;
  nombre: string;
  unidad: string;
  campo: string | null;
  ecu: string | null;
  estado: string;
  muestras: Punto[];
}
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const objeto = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
function cadena(v: unknown, max: number): string {
  if (typeof v !== 'string' || !v.trim() || v.length > max)
    throw new Error('Historico no valido.');
  return v.trim();
}
const acotar = (n: number) => Number(n.toPrecision(10));

export function leerReferenciaHistorico(
  valor: unknown,
): ReferenciaHistoricoChatbot | null {
  if (
    !objeto(valor) ||
    typeof valor.id !== 'string' ||
    !UUID.test(valor.id) ||
    typeof valor.inicio !== 'string' ||
    !Number.isFinite(Date.parse(valor.inicio)) ||
    typeof valor.duracionRealMs !== 'number' ||
    !Number.isFinite(valor.duracionRealMs) ||
    valor.duracionRealMs <= 0 ||
    valor.duracionRealMs > 660000 ||
    !(
      valor.titulo === null ||
      (typeof valor.titulo === 'string' && valor.titulo.length <= 100)
    )
  )
    return null;
  return {
    id: valor.id.toLowerCase(),
    titulo: valor.titulo,
    inicio: valor.inicio,
    duracionRealMs: valor.duracionRealMs,
  };
}

function validarSeries(valor: unknown, duracion: number): Serie[] {
  if (!Array.isArray(valor) || valor.length < 1 || valor.length > 3)
    throw new Error('Historico no valido.');
  const vistos = new Set<string>();
  return valor.map(v => {
    if (!objeto(v)) throw new Error('Historico no valido.');
    const pidCodigo = cadena(v.pidCodigo, 4);
    if (
      !/^01[0-9A-F]{2}$/.test(pidCodigo) ||
      vistos.has(pidCodigo) ||
      !Array.isArray(v.muestras) ||
      v.muestras.length > 2400 ||
      !['disponible', 'sin-lectura'].includes(String(v.estado))
    )
      throw new Error('Historico no valido.');
    vistos.add(pidCodigo);
    const ecu = v.ecu === null ? null : cadena(v.ecu, 8);
    if (ecu !== null && !/^[0-9A-F]{2,8}$/.test(ecu))
      throw new Error('Historico no valido.');
    let anterior = -1;
    const muestras = v.muestras.map(m => {
      if (
        !objeto(m) ||
        typeof m.tiempoMs !== 'number' ||
        !Number.isFinite(m.tiempoMs) ||
        m.tiempoMs < anterior ||
        m.tiempoMs < 0 ||
        m.tiempoMs > duracion ||
        !(
          m.valor === null ||
          (typeof m.valor === 'number' && Number.isFinite(m.valor))
        )
      )
        throw new Error('Historico no valido.');
      anterior = m.tiempoMs;
      return { tiempoMs: m.tiempoMs, valor: m.valor };
    });
    return {
      pidCodigo,
      nombre: cadena(v.nombre, 160),
      unidad: cadena(v.unidad, 24),
      campo: v.campo === null ? null : cadena(v.campo, 80),
      ecu,
      estado: String(v.estado),
      muestras,
    };
  });
}

function resumirSerie(
  serie: Serie,
  duracion: number,
  cantidadVentanas: number,
) {
  const validas = serie.muestras.filter(
    (m): m is Punto & { valor: number } => m.valor !== null,
  );
  let minimo = validas[0] ?? null;
  let maximo = validas[0] ?? null;
  let promedio = 0;
  let intervaloMaximo = 0;
  validas.forEach((m, i) => {
    if (m.valor < minimo.valor) minimo = m;
    if (m.valor > maximo.valor) maximo = m;
    // calculo una media de muestras, no una media ponderada por tiempo
    promedio = promedio * (i / (i + 1)) + m.valor / (i + 1);
    if (i)
      intervaloMaximo = Math.max(
        intervaloMaximo,
        m.tiempoMs - validas[i - 1].tiempoMs,
      );
  });
  const grupos = Array.from({ length: cantidadVentanas }, () => [] as Punto[]);
  for (const m of serie.muestras)
    grupos[
      Math.min(
        cantidadVentanas - 1,
        Math.floor((m.tiempoMs / duracion) * cantidadVentanas),
      )
    ].push(m);
  const evolucionReducida = grupos.map((grupo, i) => {
    const valores = grupo.filter(
      (m): m is Punto & { valor: number } => m.valor !== null,
    );
    let menor = valores[0],
      mayor = valores[0];
    for (const m of valores) {
      if (m.valor < menor.valor) menor = m;
      if (m.valor > mayor.valor) mayor = m;
    }
    const elegidos = new Set(
      [valores[0], menor, mayor, valores[valores.length - 1]].filter(Boolean),
    );
    return {
      desdeMs: acotar((duracion * i) / cantidadVentanas),
      hastaMs: acotar((duracion * (i + 1)) / cantidadVentanas),
      validas: valores.length,
      fallidas: grupo.length - valores.length,
      puntos: valores
        .filter(m => elegidos.has(m))
        .map(m => ({ tiempoMs: acotar(m.tiempoMs), valor: acotar(m.valor) })),
    };
  });
  return {
    pid: serie.pidCodigo,
    nombre: serie.nombre,
    unidad: serie.unidad,
    campo: serie.campo,
    origen: serie.ecu,
    estado: serie.estado,
    cantidadValidas: validas.length,
    cantidadFallidas: serie.muestras.length - validas.length,
    minimo: minimo
      ? { valor: acotar(minimo.valor), tiempoMs: acotar(minimo.tiempoMs) }
      : null,
    maximo: maximo
      ? { valor: acotar(maximo.valor), tiempoMs: acotar(maximo.tiempoMs) }
      : null,
    promedioMuestras: validas.length ? acotar(promedio) : null,
    primeraValida: validas[0] ?? null,
    ultimaValida: validas.at(-1) ?? null,
    intervaloMaximoEntreValidasMs:
      validas.length >= 2 ? acotar(intervaloMaximo) : null,
    evolucionReducida,
  };
}

export function prepararAnalisisHistorico(registro: HistoricoGuardadoChatbot) {
  const referencia = leerReferenciaHistorico({
    id: registro.id,
    titulo: registro.titulo,
    inicio: registro.inicio,
    duracionRealMs: registro.duracion_real_ms,
  });
  if (!referencia || !['completo', 'parcial'].includes(registro.estado))
    throw new Error('Historico no valido.');
  const series = validarSeries(registro.series, referencia.duracionRealMs);
  if (!series.some(s => s.muestras.some(m => m.valor !== null)))
    throw new Error('El historico no tiene muestras validas.');
  const crear = (ventanas: number) => ({
    version: 1,
    referencia,
    estado: registro.estado,
    motivoFin: cadena(registro.motivo_fin, 300),
    origen: 'historico_guardado',
    muestreo:
      'PID consultados de forma intercalada; no son muestras simultaneas. No se rellenan huecos ni se infiere el estado del motor.',
    reduccion:
      'Primer valor, minimo, maximo y ultimo por ventana. Resumen parcial de la curva; los datos originales se conservan. Un extremo numerico no implica una falla.',
    series: series.map(s =>
      resumirSerie(s, referencia.duracionRealMs, ventanas),
    ),
  });
  const resumen = crear(12);
  if (JSON.stringify(resumen).length <= 14000) return resumen;
  const reducido = crear(6);
  if (JSON.stringify(reducido).length > 14000)
    throw new Error('El resumen del historico supera el limite.');
  return reducido;
}
export type AnalisisHistoricoPreparado = ReturnType<
  typeof prepararAnalisisHistorico
>;
