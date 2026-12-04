export const MAX_BYTES_AUDIO = 1000000;
const MAX_CUERPO = MAX_BYTES_AUDIO + 12000;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization,apikey,content-type,x-client-info',
  'Access-Control-Allow-Methods': 'POST,OPTIONS',
};
export class ErrorTranscripcion extends Error {
  constructor(public codigo: string, public estado: number) {
    super(codigo);
  }
}
export interface UsuarioVoz {
  usuarioId: string;
}
interface FormularioAudio {
  get: (nombre: string) => string | Blob | null;
  getAll: (nombre: string) => Array<string | Blob>;
  keys: () => IterableIterator<string>;
}
export interface DependenciasTranscripcion {
  configurado: boolean;
  autenticar: (autorizacion: string) => Promise<UsuarioVoz | null>;
  reservar: (casoId: string, usuario: UsuarioVoz) => Promise<void>;
  transcribir: (audio: Blob, signal: AbortSignal) => Promise<Response>;
}
const MENSAJES: Record<string, string> = {
  sin_sesion: 'Inicia sesión nuevamente para transcribir.',
  sin_permiso: 'Ya no tienes permiso para escribir en este caso.',
  archivo_invalido: 'El audio no es válido. Vuelve a grabarlo.',
  audio_largo: 'La grabación debe durar entre un segundo y un minuto.',
  archivo_grande: 'El audio supera el tamaño permitido.',
  limite:
    'Alcanzaste el límite de transcripciones. Espera un momento o escribe tu consulta.',
  sin_voz:
    'No se pudo reconocer una consulta. Acércate al micrófono e inténtalo de nuevo.',
  texto_largo:
    'La transcripción supera el espacio del mensaje. Graba una consulta más corta.',
  cancelada: 'La transcripción fue cancelada.',
  servicio:
    'La transcripción no está disponible en este momento. Puedes escribir tu consulta.',
  tiempo:
    'La transcripción tardó demasiado. Puedes reintentarlo o escribir tu consulta.',
};

// leo solo las cajas de metadatos; el audio se envia sin recodificarlo en la funcion
export function validarAudioMp4(bytes: Uint8Array): number {
  if (bytes.byteLength > MAX_BYTES_AUDIO)
    throw new ErrorTranscripcion('archivo_grande', 413);
  if (bytes.byteLength < 32)
    throw new ErrorTranscripcion('archivo_invalido', 400);
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const texto = (p: number, n: number) =>
    String.fromCharCode(...bytes.subarray(p, p + n));
  let duracion: number | null = null,
    pistas = 0,
    sonido = 0,
    tipo = false,
    datos = false;
  function cajas(inicio: number, fin: number, nivel: number) {
    if (nivel > 4) throw new ErrorTranscripcion('archivo_invalido', 400);
    let pos = inicio;
    while (pos < fin) {
      if (fin - pos < 8) throw new ErrorTranscripcion('archivo_invalido', 400);
      let longitud = vista.getUint32(pos),
        cabecera = 8;
      if (longitud === 1) {
        if (fin - pos < 16)
          throw new ErrorTranscripcion('archivo_invalido', 400);
        longitud = Number(vista.getBigUint64(pos + 8));
        cabecera = 16;
      } else if (longitud === 0) longitud = fin - pos;
      if (
        !Number.isSafeInteger(longitud) ||
        longitud < cabecera ||
        longitud > fin - pos
      )
        throw new ErrorTranscripcion('archivo_invalido', 400);
      const nombre = texto(pos + 4, 4),
        contenido = pos + cabecera,
        finCaja = pos + longitud;
      if (nivel === 0 && nombre === 'ftyp') tipo = true;
      if (nivel === 0 && nombre === 'mdat' && longitud > cabecera) datos = true;
      if (
        (nombre === 'moov' && nivel === 0) ||
        (nombre === 'trak' && nivel === 1) ||
        (nombre === 'mdia' && nivel === 2)
      ) {
        if (nombre === 'trak') pistas++;
        cajas(contenido, finCaja, nivel + 1);
      } else if (nombre === 'mvhd' && nivel === 1) {
        if (duracion !== null || finCaja - contenido < 20)
          throw new ErrorTranscripcion('archivo_invalido', 400);
        const version = vista.getUint8(contenido);
        if (
          (version !== 0 && version !== 1) ||
          (version === 1 && finCaja - contenido < 32)
        )
          throw new ErrorTranscripcion('archivo_invalido', 400);
        const escala = vista.getUint32(contenido + (version === 1 ? 20 : 12));
        const unidades =
          version === 1
            ? Number(vista.getBigUint64(contenido + 24))
            : vista.getUint32(contenido + 16);
        duracion = escala > 0 ? (unidades / escala) * 1000 : NaN;
      } else if (nombre === 'hdlr' && nivel === 3) {
        if (finCaja - contenido < 12 || texto(contenido + 8, 4) !== 'soun')
          throw new ErrorTranscripcion('archivo_invalido', 400);
        sonido++;
      }
      pos = finCaja;
    }
  }
  cajas(0, bytes.length, 0);
  if (
    !tipo ||
    !datos ||
    pistas !== 1 ||
    sonido !== 1 ||
    duracion === null ||
    !Number.isFinite(duracion)
  )
    throw new ErrorTranscripcion('archivo_invalido', 400);
  if (duracion < 800 || duracion > 61500)
    throw new ErrorTranscripcion('audio_largo', 400);
  return duracion;
}

async function cuerpoAcotado(req: Request): Promise<Uint8Array> {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_CUERPO)
    throw new ErrorTranscripcion('archivo_grande', 413);
  const lector = req.body?.getReader();
  if (!lector) throw new ErrorTranscripcion('archivo_invalido', 400);
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await lector.read();
      if (done) break;
      total += value.length;
      if (total > MAX_CUERPO) {
        await lector.cancel();
        throw new ErrorTranscripcion('archivo_grande', 413);
      }
      partes.push(value);
    }
  } finally {
    lector.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let pos = 0;
  for (const parte of partes) {
    bytes.set(parte, pos);
    pos += parte.length;
  }
  return bytes;
}

export function crearManejadorTranscripcion(d: DependenciasTranscripcion) {
  const responder = (dato: unknown, estado = 200) =>
    Response.json(dato, { status: estado, headers: CORS });
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: CORS });
    if (req.method !== 'POST')
      return responder({ codigo: 'metodo_no_permitido' }, 405);
    try {
      const usuario = await d.autenticar(
        req.headers.get('authorization') ?? '',
      );
      if (!usuario) throw new ErrorTranscripcion('sin_sesion', 401);
      if (!d.configurado) throw new ErrorTranscripcion('servicio', 503);
      const tipo = req.headers.get('content-type') ?? '';
      if (!tipo.startsWith('multipart/form-data;'))
        throw new ErrorTranscripcion('archivo_invalido', 400);
      const bytes = await cuerpoAcotado(req);
      let form: FormularioAudio;
      try {
        form = (await new Response(bytes.buffer as ArrayBuffer, {
          headers: { 'content-type': tipo },
        }).formData()) as unknown as FormularioAudio;
      } catch {
        throw new ErrorTranscripcion('archivo_invalido', 400);
      }
      const caso = form.get('casoId'),
        archivo = form.get('audio');
      if (
        typeof caso !== 'string' ||
        !UUID.test(caso) ||
        !(archivo instanceof Blob) ||
        !['audio/mp4', 'audio/m4a', 'audio/x-m4a'].includes(archivo.type) ||
        form.getAll('audio').length !== 1 ||
        form.getAll('casoId').length !== 1 ||
        [...form.keys()].some(k => !['casoId', 'audio'].includes(k))
      )
        throw new ErrorTranscripcion('archivo_invalido', 400);
      validarAudioMp4(new Uint8Array(await archivo.arrayBuffer()));
      if (req.signal.aborted) throw new ErrorTranscripcion('cancelada', 499);
      await d.reservar(caso, usuario);
      const cancelacion = AbortSignal.any([
        req.signal,
        AbortSignal.timeout(35000),
      ]);
      let respuesta: Response;
      try {
        respuesta = await d.transcribir(archivo, cancelacion);
      } catch {
        throw new ErrorTranscripcion(
          req.signal.aborted ? 'cancelada' : 'tiempo',
          req.signal.aborted ? 499 : 504,
        );
      }
      if (!respuesta.ok)
        throw new ErrorTranscripcion(
          respuesta.status === 429 ? 'limite' : 'servicio',
          respuesta.status === 429 ? 429 : 503,
        );
      const resultado = await respuesta.json();
      const segmentos = Array.isArray(resultado.segments)
        ? resultado.segments
        : [];
      const texto =
        typeof resultado.text === 'string' ? resultado.text.trim() : '';
      if (
        !texto ||
        /^\[.*\]$/.test(texto) ||
        (segmentos.length > 0 &&
          segmentos.every(
            (s: { no_speech_prob?: number }) =>
              typeof s.no_speech_prob === 'number' && s.no_speech_prob >= 0.8,
          ))
      )
        throw new ErrorTranscripcion('sin_voz', 422);
      if (texto.length > 4000) throw new ErrorTranscripcion('texto_largo', 422);
      return responder({ texto });
    } catch (e) {
      const error =
        e instanceof ErrorTranscripcion
          ? e
          : new ErrorTranscripcion('servicio', 503);
      return responder(
        {
          codigo: error.codigo,
          mensaje: MENSAJES[error.codigo] ?? MENSAJES.servicio,
        },
        error.estado,
      );
    }
  };
}
