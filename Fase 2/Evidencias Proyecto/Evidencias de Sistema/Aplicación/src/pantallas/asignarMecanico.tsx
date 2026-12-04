import { useEstilosTematicos } from '../tema/tokensTema';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  asignarMecanicoCaso,
  ErrorRecargaAsignacion,
  listarMecanicosTaller,
} from '../casos/ServicioAsignaciones';
import { recomendarMecanicoCaso } from '../casos/ServicioRecomendacionMecanico';
import type { ResultadoRecomendacionMecanico } from '../casos/TiposRecomendacionMecanico';
import {
  obtenerCasoRecepcion,
  type CasoRecepcion,
} from '../casos/ServicioCasosRecepcion';
import type { MecanicoAsignable } from '../casos/TiposAsignacion';
import type { SesionTaller } from '../tipos/usuarioTaller';
import { useProteccionSalida } from '../componentes/ProteccionSalida';
import {
  nivelCargaTrabajo,
  type NivelCargaTrabajo,
} from '../../supabase/functions/_shared/RecomendacionMecanico';

interface Propiedades {
  sesion: SesionTaller;
  caso: CasoRecepcion;
  alVolver: () => void;
  alCompletar: (caso: CasoRecepcion) => void;
}

export function AsignarMecanico({
  sesion,
  caso,
  alVolver,
  alCompletar,
}: Propiedades) {
  const estilos = useEstilosTematicos(estilosBase);
  const [mecanicos, establecerMecanicos] = useState<MecanicoAsignable[]>([]);
  const [seleccionado, establecerSeleccionado] = useState<string | null>(null);
  const [cargando, establecerCargando] = useState(true);
  const [asignando, establecerAsignando] = useState(false);
  const [analizando, establecerAnalizando] = useState(false);
  const [error, establecerError] = useState<string | null>(null);
  const [errorIa, establecerErrorIa] = useState<string | null>(null);
  const [recomendacion, establecerRecomendacion] =
    useState<ResultadoRecomendacionMecanico | null>(null);
  const [seleccionManual, establecerSeleccionManual] = useState(false);
  const [guardada, establecerGuardada] = useState(false);
  const [intentoCarga, establecerIntentoCarga] = useState(0);
  const operacionEnCurso = useRef(false);
  const asignacionGuardada = useRef(false);
  const analisisAutomaticoIntentado = useRef(false);
  const analizarCasoRef = useRef<
    (mecanicosBase?: MecanicoAsignable[]) => Promise<void>
  >(async () => undefined);
  const pantallaActiva = useRef(true);
  const solicitarSalida = useProteccionSalida({
    ocupado: asignando || analizando,
    cambios: !guardada && Boolean(seleccionado),
  });
  const puedeAsignar =
    sesion.perfil === 'recepcion' &&
    caso.recepcionResponsableId === sesion.usuarioId &&
    !caso.mecanico &&
    (caso.estado === 'ingresado' || caso.estado === 'diagnostico_inicial');

  useEffect(() => {
    let activa = true;
    pantallaActiva.current = true;
    establecerCargando(true);
    establecerError(null);
    listarMecanicosTaller()
      .then(resultado => {
        if (!activa) return;
        establecerMecanicos(resultado);
        if (
          !analisisAutomaticoIntentado.current &&
          puedeAsignar &&
          resultado.some(mecanico => mecanico.activo)
        ) {
          analisisAutomaticoIntentado.current = true;
          analizarCasoRef.current(resultado).catch(() => undefined);
        }
      })
      .catch(capturado => {
        if (activa) {
          establecerError(
            capturado instanceof Error
              ? capturado.message
              : 'No se pudieron cargar los mecánicos.',
          );
        }
      })
      .finally(() => {
        if (activa) establecerCargando(false);
      });
    return () => {
      activa = false;
      pantallaActiva.current = false;
    };
  }, [intentoCarga, puedeAsignar]);

  const mecanicoSeleccionado = mecanicos.find(
    mecanico => mecanico.id === seleccionado,
  );
  const mecanicosOrdenados = [...mecanicos].sort((primero, segundo) => {
    const especialidad = recomendacion?.especialidad ?? null;
    const prioridadPrimero = mismaEspecialidad(
      primero.especialidad,
      especialidad,
    )
      ? 0
      : 1;
    const prioridadSegundo = mismaEspecialidad(
      segundo.especialidad,
      especialidad,
    )
      ? 0
      : 1;
    return (
      prioridadPrimero - prioridadSegundo ||
      Number(segundo.activo) - Number(primero.activo) ||
      primero.casosActivos - segundo.casosActivos ||
      primero.nombre.localeCompare(segundo.nombre, 'es', {
        sensitivity: 'base',
      })
    );
  });

  async function analizarCaso(mecanicosBase?: MecanicoAsignable[]) {
    if (analizando || asignando || !puedeAsignar) return;
    establecerAnalizando(true);
    establecerErrorIa(null);
    try {
      const resultado = await recomendarMecanicoCaso(caso.id);
      if (!pantallaActiva.current) return;
      establecerRecomendacion(resultado);
      establecerSeleccionManual(false);
      const actualizados = await listarMecanicosTaller().catch(() => null);
      if (!pantallaActiva.current) return;
      if (actualizados) establecerMecanicos(actualizados);
      const recomendado = resultado.mecanicoRecomendado;
      const vigente = (actualizados ?? mecanicosBase ?? mecanicos).find(
        mecanico => mecanico.id === recomendado?.id && mecanico.activo,
      );
      establecerSeleccionado(vigente?.id ?? null);
      if (recomendado && !vigente) {
        establecerErrorIa(
          'El mecánico recomendado cambió de estado. Selecciona otro trabajador.',
        );
      }
    } catch (capturado) {
      if (pantallaActiva.current)
        establecerErrorIa(
          capturado instanceof Error
            ? capturado.message
            : 'No se pudo analizar el caso. Puedes asignar manualmente.',
        );
    } finally {
      if (pantallaActiva.current) establecerAnalizando(false);
    }
  }
  analizarCasoRef.current = analizarCaso;

  async function recargarCaso() {
    const actualizado = await obtenerCasoRecepcion(caso.id);
    if (
      !actualizado ||
      !actualizado.mecanico ||
      actualizado.estado === 'ingresado' ||
      actualizado.estado === 'diagnostico_inicial'
    ) {
      throw new Error(
        'La asignación se guardó, pero no se pudo recuperar el caso actualizado. Reintenta la consulta.',
      );
    }
    if (pantallaActiva.current) alCompletar(actualizado);
  }

  async function asignar() {
    if (operacionEnCurso.current) return;
    if (!asignacionGuardada.current && !puedeAsignar) return;
    if (!asignacionGuardada.current && !seleccionado) {
      establecerError('Selecciona un mecánico para continuar.');
      return;
    }
    establecerError(null);
    // bloqueo la segunda pulsacion sin esperar al siguiente render
    operacionEnCurso.current = true;
    establecerAsignando(true);
    try {
      if (!asignacionGuardada.current) {
        const mecanicosActuales = await listarMecanicosTaller();
        if (pantallaActiva.current) establecerMecanicos(mecanicosActuales);
        const mecanicoVigente = mecanicosActuales.find(
          mecanico => mecanico.id === seleccionado && mecanico.activo,
        );
        if (!mecanicoVigente) {
          throw new Error(
            'El mecánico seleccionado ya no está activo. Selecciona otro trabajador.',
          );
        }
        try {
          await asignarMecanicoCaso(
            {
              casoId: caso.id,
              mecanicoId: seleccionado!,
              prioridad: caso.prioridad,
            },
            sesion,
          );
        } catch (capturado) {
          if (!(capturado instanceof ErrorRecargaAsignacion)) throw capturado;
        }
        asignacionGuardada.current = true;
        if (pantallaActiva.current) establecerGuardada(true);
      }
      // leo el nombre y el estado desde la bd, no los doy por guardados en la pantalla
      await recargarCaso();
    } catch (capturado) {
      if (pantallaActiva.current)
        establecerError(
          capturado instanceof Error
            ? capturado.message
            : 'No se pudo asignar el mecánico.',
        );
    } finally {
      operacionEnCurso.current = false;
      if (pantallaActiva.current) establecerAsignando(false);
    }
  }

  function solicitarConfirmacion() {
    if (!mecanicoSeleccionado?.activo || asignando || analizando) {
      establecerError('Selecciona un mecánico activo para continuar.');
      return;
    }
    Alert.alert(
      'Confirmar asignación',
      `¿Asignar el caso a ${mecanicoSeleccionado.nombre}? La recomendación de IA no realiza esta acción por sí sola.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Confirmar', onPress: () => asignar().catch(() => undefined) },
      ],
    );
  }

  const codigoOrden = `OT-${caso.id.slice(0, 8).toUpperCase()}`;

  return (
    <ScrollView
      style={estilos.pantalla}
      contentContainerStyle={estilos.contenido}
    >
      <View style={estilos.cabecera}>
        <Pressable
          accessibilityLabel="Volver"
          accessibilityRole="button"
          disabled={asignando || analizando}
          onPress={() => solicitarSalida(alVolver)}
          style={[
            estilos.volver,
            (asignando || analizando) && estilos.deshabilitado,
          ]}
        >
          <Text style={estilos.flechaVolver}>‹</Text>
        </Pressable>
        <View>
          <Text style={estilos.seccion}>Recepción</Text>
          <Text style={estilos.titulo}>Asignar mecánico</Text>
        </View>
      </View>

      <View style={estilos.resumen}>
        <View style={estilos.filaOrden}>
          <Text style={estilos.codigoOrden}>{codigoOrden}</Text>
          <Text style={estilos.estado}>
            {guardada
              ? 'Asignado'
              : caso.estado === 'diagnostico_inicial'
              ? 'Diagnóstico inicial'
              : 'Ingresado'}
          </Text>
        </View>
        <Resumen etiqueta="Cliente" valor={caso.cliente} />
        <Resumen
          etiqueta="Vehículo"
          valor={`${caso.vehiculo}  •  ${caso.patente}`}
        />
        <Resumen
          etiqueta="Motivo de ingreso"
          valor={caso.motivoIngreso}
          secundario
        />
      </View>

      <Pressable
        accessibilityRole="button"
        disabled={analizando || asignando || !puedeAsignar}
        onPress={() => analizarCaso()}
        style={({ pressed }) => [
          estilos.botonIa,
          pressed && estilos.presionado,
          (analizando || asignando || !puedeAsignar) && estilos.deshabilitado,
        ]}
      >
        {analizando ? <ActivityIndicator color="#FFFFFF" size="small" /> : null}
        <Text style={estilos.textoBotonIa}>
          {analizando
            ? 'Analizando caso…'
            : recomendacion
            ? 'Volver a analizar con IA'
            : 'Recomendar mecánico con IA'}
        </Text>
      </Pressable>

      {!recomendacion && !seleccionManual ? (
        <Pressable
          accessibilityRole="button"
          disabled={asignando || analizando}
          onPress={() => {
            establecerSeleccionado(null);
            establecerSeleccionManual(true);
          }}
          style={estilos.botonSecundario}
        >
          <Text style={estilos.textoBotonSecundario}>
            Continuar con asignación manual
          </Text>
        </Pressable>
      ) : null}

      {errorIa ? (
        <Text accessibilityRole="alert" style={estilos.error}>
          {errorIa}
        </Text>
      ) : null}

      {recomendacion ? (
        <View style={estilos.panelIa}>
          <Text style={estilos.tituloPanelIa}>
            {recomendacion.origen === 'regla'
              ? 'Recomendación inmediata'
              : 'Análisis'}
          </Text>
          <Resumen
            etiqueta="Especialidad recomendada"
            valor={recomendacion.especialidad ?? 'Sin coincidencia adecuada'}
          />
          <Resumen
            etiqueta="Justificación"
            valor={recomendacion.justificacion}
            secundario
          />
          <Resumen
            etiqueta="Antecedentes"
            valor={
              recomendacion.resumenCaso.antecedentes ??
              'Sin antecedentes registrados'
            }
            secundario
          />
          <Resumen
            etiqueta="Escaneo inicial"
            valor={recomendacion.resumenCaso.resumenEscaneo}
            secundario
          />
          <Text style={estilos.advertenciaIa}>{recomendacion.advertencia}</Text>

          {recomendacion.mecanicoRecomendado ? (
            <View style={estilos.recomendado}>
              <Text style={estilos.etiquetaRecomendado}>
                MECÁNICO RECOMENDADO
              </Text>
              <Text style={estilos.nombreRecomendado}>
                {recomendacion.mecanicoRecomendado.nombre}
              </Text>
              <Text style={estilos.detalleRecomendado}>
                {recomendacion.mecanicoRecomendado.especialidad} ·{' '}
                {textoCarga(recomendacion.mecanicoRecomendado.casosActivos)}
              </Text>
              <Text
                style={[
                  estilos.indicadorCarga,
                  estiloNivelCarga(
                    nivelCargaTrabajo(
                      recomendacion.mecanicoRecomendado.casosActivos,
                    ),
                    estilos,
                  ),
                ]}
              >
                CARGA{' '}
                {textoNivelCarga(
                  nivelCargaTrabajo(
                    recomendacion.mecanicoRecomendado.casosActivos,
                  ),
                ).toUpperCase()}
              </Text>
              {recomendacion.motivoSeleccion ? (
                <Text style={estilos.motivoSeleccion}>
                  {recomendacion.motivoSeleccion}
                </Text>
              ) : null}
            </View>
          ) : (
            <Text style={estilos.sinMecanicos}>
              {recomendacion.motivoSeleccion ??
                'No hay mecánicos disponibles de esta especialidad.'}
            </Text>
          )}

          <Pressable
            accessibilityRole="button"
            disabled={asignando || analizando}
            onPress={() => {
              establecerSeleccionado(null);
              establecerSeleccionManual(true);
            }}
            style={estilos.botonSecundario}
          >
            <Text style={estilos.textoBotonSecundario}>Cambiar mecánico</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={estilos.cabeceraLista}>
        <Text style={estilos.etiquetaLista}>Mecánicos del taller</Text>
        {seleccionManual ? (
          <Text style={estilos.modoManual}>SELECCIÓN MANUAL</Text>
        ) : null}
      </View>
      {cargando ? (
        <ActivityIndicator color="#287FFF" style={estilos.cargando} />
      ) : mecanicos.length === 0 ? (
        <Text style={estilos.sinMecanicos}>
          No hay mecánicos registrados para asignar.
        </Text>
      ) : (
        <View style={estilos.lista}>
          {mecanicosOrdenados.map(mecanico => {
            const activo = seleccionado === mecanico.id;
            const nivelCarga = nivelCargaTrabajo(mecanico.casosActivos);
            return (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: activo }}
                disabled={
                  asignando ||
                  analizando ||
                  guardada ||
                  !puedeAsignar ||
                  !mecanico.activo
                }
                key={mecanico.id}
                onPress={() => {
                  establecerSeleccionado(mecanico.id);
                  establecerSeleccionManual(
                    mecanico.id !== recomendacion?.mecanicoRecomendado?.id,
                  );
                }}
                style={[
                  estilos.mecanico,
                  activo && estilos.mecanicoActivo,
                  !mecanico.activo && estilos.mecanicoInactivo,
                ]}
              >
                <View style={[estilos.avatar, activo && estilos.avatarActivo]}>
                  <Text
                    style={[
                      estilos.iniciales,
                      activo && estilos.inicialesActivas,
                    ]}
                  >
                    {obtenerIniciales(mecanico.nombre)}
                  </Text>
                </View>
                <View style={estilos.datosMecanico}>
                  <Text style={estilos.nombreMecanico}>{mecanico.nombre}</Text>
                  <Text
                    style={[
                      estilos.especialidad,
                      activo && estilos.especialidadActiva,
                    ]}
                  >
                    {mecanico.especialidad || 'Sin especialidad registrada'}
                  </Text>
                  <Text style={estilos.cargaMecanico}>
                    {textoCarga(mecanico.casosActivos)} · Carga{' '}
                    {textoNivelCarga(nivelCarga).toLocaleLowerCase('es')}
                  </Text>
                  {mecanico.id === recomendacion?.mecanicoRecomendado?.id ? (
                    <Text style={estilos.marcaRecomendada}>
                      Recomendado automáticamente
                    </Text>
                  ) : recomendacion?.especialidad &&
                    mismaEspecialidad(
                      mecanico.especialidad,
                      recomendacion.especialidad,
                    ) ? (
                    <Text style={estilos.marcaCompatible}>
                      Alternativa de la misma especialidad
                    </Text>
                  ) : null}
                </View>
                <View style={[estilos.radio, activo && estilos.radioActivo]}>
                  {activo ? <View style={estilos.centroRadio} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      {error ? (
        <Text accessibilityRole="alert" style={estilos.error}>
          {error}
        </Text>
      ) : null}
      {!puedeAsignar && !guardada ? (
        <Text style={estilos.error}>
          El caso ya fue asignado o no pertenece a esta recepción.
        </Text>
      ) : null}
      {!cargando && error && mecanicos.length === 0 && !guardada ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => establecerIntentoCarga(valor => valor + 1)}
          style={estilos.boton}
        >
          <Text style={estilos.textoBoton}>Recargar mecánicos</Text>
        </Pressable>
      ) : null}

      <Pressable
        accessibilityRole="button"
        disabled={
          asignando ||
          analizando ||
          (!guardada &&
            (cargando ||
              mecanicos.length === 0 ||
              !puedeAsignar ||
              !mecanicoSeleccionado?.activo))
        }
        onPress={solicitarConfirmacion}
        style={({ pressed }) => [
          estilos.boton,
          pressed && estilos.presionado,
          (asignando ||
            analizando ||
            (!guardada &&
              (cargando ||
                mecanicos.length === 0 ||
                !puedeAsignar ||
                !mecanicoSeleccionado?.activo))) &&
            estilos.deshabilitado,
        ]}
      >
        {asignando ? <ActivityIndicator color="#FFFFFF" size="small" /> : null}
        <Text style={estilos.textoBoton}>
          {asignando
            ? 'Procesando...'
            : guardada
            ? 'Reintentar consulta'
            : 'Confirmar asignación'}
        </Text>
      </Pressable>
    </ScrollView>
  );
}

function Resumen({
  etiqueta,
  valor,
  secundario = false,
}: {
  etiqueta: string;
  valor: string;
  secundario?: boolean;
}) {
  const estilos = useEstilosTematicos(estilosBase);
  return (
    <View style={estilos.datoResumen}>
      <Text style={estilos.etiquetaResumen}>{etiqueta}</Text>
      <Text
        style={[estilos.valorResumen, secundario && estilos.valorSecundario]}
      >
        {valor}
      </Text>
    </View>
  );
}

function obtenerIniciales(nombre: string): string {
  return nombre
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(parte => parte.charAt(0).toUpperCase())
    .join('');
}

function claveEspecialidad(valor: string | null): string | null {
  const normalizada = valor
    ?.trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es')
    .replace(/\s+/g, ' ');
  return normalizada || null;
}

function mismaEspecialidad(
  primera: string | null,
  segunda: string | null,
): boolean {
  const clave = claveEspecialidad(primera);
  return clave !== null && clave === claveEspecialidad(segunda);
}

function textoCarga(casos: number): string {
  return `${casos} ${casos === 1 ? 'caso activo' : 'casos activos'}`;
}

function textoNivelCarga(nivel: NivelCargaTrabajo): string {
  if (nivel === 'alta') return 'Alta';
  if (nivel === 'media') return 'Media';
  return 'Baja';
}

function estiloNivelCarga(
  nivel: NivelCargaTrabajo,
  estilos: typeof estilosBase,
) {
  if (nivel === 'alta') return estilos.cargaAlta;
  if (nivel === 'media') return estilos.cargaMedia;
  return estilos.cargaBaja;
}

const estilosBase = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: '#0D0D0E' },
  contenido: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 36 },
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 24,
  },
  volver: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#2C2C30',
  },
  flechaVolver: { color: '#E8E8EA', fontSize: 30, lineHeight: 31 },
  seccion: {
    color: '#13C296',
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 4,
  },
  titulo: { color: '#F4F4F5', fontSize: 23, fontWeight: '700' },
  resumen: {
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#2D2D31',
    borderRadius: 17,
    padding: 15,
  },
  filaOrden: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  codigoOrden: {
    color: '#13C296',
    backgroundColor: '#10372D',
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 5,
    fontSize: 11,
    fontWeight: '800',
  },
  estado: { color: '#888890', fontSize: 11 },
  datoResumen: { marginTop: 10 },
  etiquetaResumen: {
    color: '#888890',
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 3,
  },
  valorResumen: { color: '#F0F0F2', fontSize: 14, fontWeight: '700' },
  valorSecundario: {
    color: '#A1A1AA',
    fontSize: 12,
    fontWeight: '400',
    lineHeight: 18,
  },
  etiquetaLista: {
    color: '#929299',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 25,
    marginBottom: 11,
  },
  cabeceraLista: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modoManual: {
    color: '#F4B860',
    fontSize: 9,
    fontWeight: '800',
    marginTop: 25,
  },
  cargando: { marginVertical: 26 },
  sinMecanicos: { color: '#8C8C94', fontSize: 13, paddingVertical: 20 },
  lista: { gap: 10 },
  mecanico: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#2D2D31',
    borderRadius: 15,
    padding: 12,
  },
  mecanicoActivo: { backgroundColor: '#10251F', borderColor: '#13C296' },
  mecanicoInactivo: { opacity: 0.5 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#28282C',
  },
  avatarActivo: { backgroundColor: '#13C296' },
  iniciales: { color: '#9A9AA1', fontSize: 12, fontWeight: '800' },
  inicialesActivas: { color: '#061B15' },
  datosMecanico: { flex: 1, marginHorizontal: 12 },
  nombreMecanico: { color: '#F1F1F3', fontSize: 14, fontWeight: '700' },
  especialidad: { color: '#898990', fontSize: 11, marginTop: 4 },
  especialidadActiva: { color: '#21CFA3' },
  cargaMecanico: { color: '#898990', fontSize: 10, marginTop: 3 },
  indicadorCarga: {
    alignSelf: 'flex-start',
    borderRadius: 6,
    fontSize: 9,
    fontWeight: '900',
    marginTop: 8,
    overflow: 'hidden',
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  cargaBaja: { color: '#13C296', backgroundColor: '#10372D' },
  cargaMedia: { color: '#F4B860', backgroundColor: '#3B2C14' },
  cargaAlta: { color: '#FF9C94', backgroundColor: '#3D1D1D' },
  marcaRecomendada: {
    color: '#13C296',
    fontSize: 9,
    fontWeight: '800',
    marginTop: 4,
  },
  marcaCompatible: {
    color: '#75E4C5',
    fontSize: 9,
    fontWeight: '700',
    marginTop: 4,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#36363B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActivo: { borderColor: '#13C296' },
  centroRadio: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#13C296',
  },
  error: { color: '#FF9C94', fontSize: 12, lineHeight: 18, marginTop: 14 },
  botonIa: {
    minHeight: 52,
    flexDirection: 'row',
    gap: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#287FFF',
    borderRadius: 13,
    marginTop: 18,
  },
  textoBotonIa: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  panelIa: {
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#2D2D31',
    borderRadius: 17,
    padding: 15,
    marginTop: 16,
  },
  tituloPanelIa: { color: '#75E4C5', fontSize: 15, fontWeight: '800' },
  advertenciaIa: {
    color: '#F4B860',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 14,
  },
  recomendado: {
    backgroundColor: '#10251F',
    borderWidth: 1,
    borderColor: '#176B56',
    borderRadius: 12,
    padding: 13,
    marginTop: 14,
  },
  etiquetaRecomendado: { color: '#13C296', fontSize: 9, fontWeight: '900' },
  nombreRecomendado: {
    color: '#F4F4F5',
    fontSize: 16,
    fontWeight: '800',
    marginTop: 6,
  },
  detalleRecomendado: { color: '#A1A1AA', fontSize: 11, marginTop: 4 },
  motivoSeleccion: {
    color: '#A1A1AA',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 9,
  },
  botonSecundario: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#3F3F46',
    borderRadius: 11,
    marginTop: 14,
  },
  textoBotonSecundario: { color: '#E4E4E7', fontSize: 12, fontWeight: '700' },
  boton: {
    minHeight: 52,
    flexDirection: 'row',
    gap: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#13C296',
    borderRadius: 13,
    marginTop: 22,
  },
  textoBoton: { color: '#061B15', fontSize: 14, fontWeight: '800' },
  presionado: { opacity: 0.78 },
  deshabilitado: { opacity: 0.5 },
});

export default AsignarMecanico;
