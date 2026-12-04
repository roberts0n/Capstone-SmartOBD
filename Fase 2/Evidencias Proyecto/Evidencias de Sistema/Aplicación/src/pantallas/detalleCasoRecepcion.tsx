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
import type { CasoRecepcion } from '../casos/ServicioCasosRecepcion';
import {
  cerrarCasoDiagnostico,
  obtenerCasoRecepcion,
} from '../casos/ServicioCasosRecepcion';
import type { EstadoCasoDiagnostico } from '../casos/TiposCasoDiagnostico';
import { useCapturaSnapshot } from '../diagnosticos/usarCapturaSnapshot';
import {
  listarSnapshotsCaso,
  obtenerSnapshotDiagnostico,
} from '../diagnosticos/ServicioSnapshotsDiagnostico';
import type { CondicionMotorSnapshot } from '../diagnosticos/TiposSnapshotDiagnostico';
import type { SnapshotDiagnostico } from '../diagnosticos/TiposSnapshotDiagnostico';
import { useSesionEscanerObd } from '../escaner/ContextoEscanerObd';
import type { SesionTaller } from '../tipos/usuarioTaller';
import { useProteccionSalida } from '../componentes/ProteccionSalida';

interface Propiedades {
  caso: CasoRecepcion;
  sesion: SesionTaller;
  alVolver: () => void;
  alAbrirEscaner: () => void;
  alActualizarCaso: (caso: CasoRecepcion) => void;
  alAsignarMecanico: () => void;
}

export function DetalleCasoRecepcion({
  caso,
  sesion,
  alVolver,
  alAbrirEscaner,
  alActualizarCaso,
  alAsignarMecanico,
}: Propiedades) {
  const estilos = useEstilosTematicos(estilosBase);
  const sesionEscaner = useSesionEscanerObd();
  const captura = useCapturaSnapshot();
  const [cerrando, establecerCerrando] = useState(false);
  const [avisoCierre, establecerAvisoCierre] = useState<string | null>(null);
  const cierreEnCurso = useRef(false);
  const solicitarSalida = useProteccionSalida({
    ocupado: captura.enCurso || cerrando,
    cancelar: !cerrando && captura.puedeCancelar ? captura.cancelar : undefined,
  });
  const [confirmando, establecerConfirmando] = useState(false);
  const [consultando, establecerConsultando] = useState(true);
  const [snapshotIngreso, establecerSnapshotIngreso] =
    useState<SnapshotDiagnostico | null>(null);
  const [errorConsulta, establecerErrorConsulta] = useState<string | null>(
    null,
  );
  const [intentoConsulta, establecerIntentoConsulta] = useState(0);
  const confirmacionAbierta = useRef(false);
  const pantallaActiva = useRef(true);

  useEffect(() => {
    let activo = true;
    pantallaActiva.current = true;
    async function consultarSnapshot() {
      establecerConsultando(true);
      establecerErrorConsulta(null);
      try {
        const resumenes = await listarSnapshotsCaso(caso.id);
        const ingreso = resumenes.find(item => item.tipo === 'ingreso');
        const detalle = ingreso
          ? await obtenerSnapshotDiagnostico(ingreso.id)
          : null;
        if (ingreso && !detalle)
          throw new Error('No se pudo recuperar el escaneo inicial.');
        if (activo) establecerSnapshotIngreso(detalle);
      } catch (capturado) {
        if (activo) establecerErrorConsulta(mensajeError(capturado));
      } finally {
        if (activo) establecerConsultando(false);
      }
    }

    consultarSnapshot().catch(() => undefined);
    return () => {
      activo = false;
      pantallaActiva.current = false;
    };
  }, [caso.id, intentoConsulta]);

  const escanerListo = sesionEscaner.estaPreparado();

  async function comenzar(condicionMotor: CondicionMotorSnapshot) {
    if (
      !puedeCapturar ||
      consultando ||
      errorConsulta ||
      !sesionEscaner.estaPreparado()
    )
      return;
    const resultado = await captura.iniciar({
      casoId: caso.id,
      vehiculoId: caso.vehiculoId,
      tipo: 'ingreso',
      condicionMotor,
      sesionTaller: sesion,
    });
    if (!resultado || !pantallaActiva.current) return;

    mostrarResultado(resultado);
  }

  function mostrarResultado(resultado: NonNullable<typeof captura.resultado>) {
    establecerSnapshotIngreso(resultado.snapshotGuardado);
    establecerConfirmando(false);
    alActualizarCaso({
      ...caso,
      vin: resultado.vinLeido ?? caso.vin,
      estado: 'diagnostico_inicial',
      snapshotIngreso: {
        id: resultado.snapshotGuardado.id,
        estado: resultado.snapshotGuardado.estado,
      },
    });
  }

  const esResponsable =
    sesion.perfil === 'recepcion' &&
    caso.recepcionResponsableId === sesion.usuarioId;
  const admiteAsignacion =
    esResponsable &&
    !caso.mecanico &&
    (caso.estado === 'ingresado' || caso.estado === 'diagnostico_inicial');
  const puedeCapturar =
    esResponsable &&
    caso.estado === 'ingresado' &&
    !snapshotIngreso &&
    !captura.pendienteRecuperacion;

  async function cerrarCaso() {
    if (
      cierreEnCurso.current ||
      !pantallaActiva.current ||
      !esResponsable ||
      caso.estado !== 'diagnosticado'
    )
      return;
    cierreEnCurso.current = true;
    establecerCerrando(true);
    establecerAvisoCierre(null);
    try {
      await cerrarCasoDiagnostico(caso.id, sesion);
      if (pantallaActiva.current)
        establecerAvisoCierre(
          'Caso cerrado. El historial se conserva para consulta.',
        );
    } catch (capturado) {
      if (pantallaActiva.current)
        establecerAvisoCierre(mensajeError(capturado));
    } finally {
      // consulto incluso si se perdio la respuesta del cierre para no repetirlo a ciegas
      try {
        const actualizado = await obtenerCasoRecepcion(caso.id);
        if (actualizado && pantallaActiva.current)
          alActualizarCaso(actualizado);
        else if (pantallaActiva.current)
          establecerAvisoCierre(
            'No se pudo recuperar el caso. Vuelve al listado para consultarlo.',
          );
      } catch {
        if (pantallaActiva.current)
          establecerAvisoCierre(
            'No se pudo confirmar el estado. Vuelve al listado antes de reintentar.',
          );
      }
      cierreEnCurso.current = false;
      if (pantallaActiva.current) establecerCerrando(false);
    }
  }

  function confirmarCierre() {
    if (confirmacionAbierta.current || cierreEnCurso.current) return;
    confirmacionAbierta.current = true;
    Alert.alert(
      'Cerrar caso',
      'El diagnóstico y su historial quedarán disponibles solo para consulta.',
      [
        {
          text: 'Cancelar',
          style: 'cancel',
          onPress: () => {
            confirmacionAbierta.current = false;
          },
        },
        {
          text: 'Cerrar caso',
          onPress: () => {
            confirmacionAbierta.current = false;
            cerrarCaso().catch(() => undefined);
          },
        },
      ],
      { cancelable: false },
    );
  }

  function prepararAsignacion() {
    if (
      !admiteAsignacion ||
      consultando ||
      errorConsulta ||
      captura.enCurso ||
      confirmacionAbierta.current
    )
      return;
    if (snapshotIngreso) {
      alAsignarMecanico();
      return;
    }
    // si falta el escaneo, prefiero que recepcion lo confirme antes de entregar el caso
    confirmacionAbierta.current = true;
    Alert.alert(
      'Asignar sin escaneo inicial',
      'Este caso no tiene un escaneo de ingreso guardado. ¿Continuar con la asignación?',
      [
        {
          text: 'Cancelar',
          style: 'cancel',
          onPress: () => {
            confirmacionAbierta.current = false;
          },
        },
        {
          text: 'Continuar',
          onPress: () => {
            confirmacionAbierta.current = false;
            if (pantallaActiva.current) alAsignarMecanico();
          },
        },
      ],
      { cancelable: false },
    );
  }
  return (
    <ScrollView
      style={estilos.pantalla}
      contentContainerStyle={estilos.contenido}
    >
      <View style={estilos.cabecera}>
        <Pressable
          accessibilityLabel="Volver"
          accessibilityRole="button"
          onPress={() => solicitarSalida(alVolver)}
          style={estilos.volver}
        >
          <Text style={estilos.flechaVolver}>‹</Text>
        </Pressable>
        <View style={estilos.textosCabecera}>
          <Text style={estilos.titulo}>Caso {codigoCaso(caso.id)}</Text>
          <Text style={estilos.estado}>{nombreEstado(caso.estado)}</Text>
        </View>
      </View>

      <View style={estilos.bloque}>
        <Dato etiqueta="Cliente" valor={caso.cliente} />
        <Dato etiqueta="Vehículo" valor={caso.vehiculo} />
        <Dato etiqueta="Patente" valor={caso.patente} />
        <Dato etiqueta="VIN" valor={caso.vin ?? 'Pendiente de lectura'} />
        <Dato
          etiqueta="Mecánico"
          valor={caso.mecanico ?? 'Sin mecánico asignado'}
        />
      </View>

      <Text style={estilos.etiquetaMotivo}>Motivo de ingreso</Text>
      <Text style={estilos.motivo}>{caso.motivoIngreso}</Text>

      {caso.conclusionTecnica ? (
        <View style={estilos.bloque}>
          <Dato etiqueta="Conclusión técnica" valor={caso.conclusionTecnica} />
          {caso.cerradoEn ? (
            <Dato
              etiqueta="Cierre"
              valor={new Date(caso.cerradoEn).toLocaleString('es-CL')}
            />
          ) : null}
        </View>
      ) : null}

      <View style={estilos.seccionDiagnostico}>
        <Text style={estilos.tituloSeccion}>Escaneo inicial</Text>

        {consultando ? (
          <ActivityIndicator color="#287FFF" style={estilos.cargando} />
        ) : snapshotIngreso ? (
          <ResumenSnapshot snapshot={snapshotIngreso} />
        ) : (
          <>
            <Text style={estilos.textoSecundario}>
              {escanerListo
                ? 'Escáner conectado y listo.'
                : 'Conecta y verifica el escáner para comenzar.'}
            </Text>

            {puedeCapturar && !errorConsulta && !escanerListo ? (
              <Boton etiqueta="Conectar escáner" alPresionar={alAbrirEscaner} />
            ) : puedeCapturar && !errorConsulta && !confirmando ? (
              <Boton
                etiqueta="Preparar escaneo inicial"
                alPresionar={() => establecerConfirmando(true)}
              />
            ) : puedeCapturar && !errorConsulta && confirmando ? (
              <View style={estilos.confirmacion}>
                <Text style={estilos.textoConfirmacion}>
                  Mantén el vehículo detenido, ventilado y con el freno
                  aplicado.
                </Text>
                <Boton
                  etiqueta="Motor en marcha: verificar y comenzar"
                  alPresionar={() => comenzar('en_marcha')}
                  deshabilitado={captura.enCurso}
                />
                <Boton
                  etiqueta="El motor no arranca: captura parcial"
                  alPresionar={() => comenzar('no_arranca')}
                  deshabilitado={captura.enCurso}
                  secundario
                />
              </View>
            ) : (
              <Text style={estilos.textoSecundario}>
                {esResponsable
                  ? 'No se puede iniciar otro escaneo de ingreso en este momento.'
                  : 'Solo la recepción responsable puede preparar este caso.'}
              </Text>
            )}
          </>
        )}

        {captura.enCurso && captura.progreso ? (
          <View style={estilos.progreso}>
            <ActivityIndicator color="#287FFF" />
            <Text style={estilos.textoProgreso}>
              {captura.progreso.mensaje}
            </Text>
            {captura.puedeCancelar ? (
              <Pressable onPress={captura.cancelar}>
                <Text style={estilos.cancelar}>Cancelar</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {captura.error ? (
          <Text style={estilos.error}>{captura.error}</Text>
        ) : null}
        {captura.pendienteRecuperacion ? (
          <Boton
            etiqueta="Recuperar resultado"
            deshabilitado={captura.enCurso}
            alPresionar={async () => {
              const recuperado = await captura.recuperar();
              if (recuperado && pantallaActiva.current)
                mostrarResultado(recuperado);
            }}
          />
        ) : null}
        {!captura.enCurso &&
        !captura.error &&
        captura.progreso &&
        !snapshotIngreso ? (
          <Text style={estilos.textoSecundario}>
            {captura.progreso.mensaje}
          </Text>
        ) : null}
        {errorConsulta ? (
          <Text style={estilos.error}>{errorConsulta}</Text>
        ) : null}
        {errorConsulta ? (
          <Boton
            etiqueta="Reintentar consulta"
            alPresionar={() => establecerIntentoConsulta(valor => valor + 1)}
          />
        ) : null}
        {captura.resultado?.advertencias?.map(advertencia => (
          <Text key={advertencia} style={estilos.advertencia}>
            {advertencia}
          </Text>
        ))}
      </View>
      {esResponsable && caso.estado === 'diagnosticado' ? (
        <Boton
          etiqueta={cerrando ? 'Cerrando...' : 'Cerrar caso'}
          alPresionar={confirmarCierre}
          deshabilitado={cerrando || captura.enCurso || consultando}
        />
      ) : null}
      {avisoCierre ? (
        <Text accessibilityRole="alert" style={estilos.textoSecundario}>
          {avisoCierre}
        </Text>
      ) : null}
      {admiteAsignacion ? (
        <Boton
          etiqueta="Asignar mecánico"
          alPresionar={prepararAsignacion}
          deshabilitado={
            consultando ||
            Boolean(errorConsulta) ||
            captura.enCurso ||
            Boolean(captura.pendienteRecuperacion)
          }
        />
      ) : null}
    </ScrollView>
  );
}

function ResumenSnapshot({ snapshot }: { snapshot: SnapshotDiagnostico }) {
  const estilos = useEstilosTematicos(estilosBase);
  return (
    <View style={estilos.resumen}>
      <Text style={estilos.resultadoPrincipal}>
        {snapshot.estado === 'completo'
          ? 'Escaneo completo'
          : 'Escaneo parcial'}
      </Text>
      <Text style={estilos.textoSecundario}>
        {snapshot.valoresPid.length} lecturas ·{' '}
        {new Set(snapshot.codigosDtc.map(item => item.codigo)).size} DTC
      </Text>
      {(['03', '07', '0A'] as const).map(modo => {
        const codigos = [
          ...new Set(
            snapshot.codigosDtc
              .filter(item => item.modoObd === modo)
              .map(item => item.codigo),
          ),
        ];
        if (!codigos.length) return null;
        return (
          <Text key={modo} style={estilos.textoSecundario}>
            {modo === '03'
              ? 'Confirmados'
              : modo === '07'
              ? 'Pendientes'
              : 'Permanentes'}
            : {codigos.join(', ')}
          </Text>
        );
      })}
      {!snapshot.codigosDtc.length ? (
        <Text style={estilos.textoSecundario}>
          Sin códigos DTC registrados en esta captura.
        </Text>
      ) : null}
      {snapshot.motivoParcial ? (
        <Text style={estilos.advertencia}>
          Motivo: {nombreMotivoParcial(snapshot.motivoParcial)}
        </Text>
      ) : null}
    </View>
  );
}

function Boton({
  etiqueta,
  alPresionar,
  deshabilitado = false,
  secundario = false,
}: {
  etiqueta: string;
  alPresionar: () => void;
  deshabilitado?: boolean;
  secundario?: boolean;
}) {
  const estilos = useEstilosTematicos(estilosBase);
  return (
    <Pressable
      accessibilityRole="button"
      disabled={deshabilitado}
      onPress={alPresionar}
      style={[
        estilos.boton,
        secundario && estilos.botonSecundario,
        deshabilitado && estilos.deshabilitado,
      ]}
    >
      <Text style={estilos.textoBoton}>{etiqueta}</Text>
    </Pressable>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  const estilos = useEstilosTematicos(estilosBase);
  return (
    <View style={estilos.dato}>
      <Text style={estilos.etiqueta}>{etiqueta}</Text>
      <Text style={estilos.valor}>{valor}</Text>
    </View>
  );
}

function codigoCaso(id: string): string {
  return `OT-${id.slice(0, 8).toUpperCase()}`;
}

function nombreEstado(estado: EstadoCasoDiagnostico): string {
  const nombres: Record<EstadoCasoDiagnostico, string> = {
    ingresado: 'Ingresado',
    diagnostico_inicial: 'Diagnóstico inicial',
    asignado: 'Asignado',
    en_revision: 'En revisión',
    diagnosticado: 'Diagnosticado',
    cerrado: 'Cerrado',
  };
  return nombres[estado];
}

function nombreMotivoParcial(motivo: SnapshotDiagnostico['motivoParcial']) {
  if (motivo === 'motor_no_arranca') return 'el motor no arranca';
  if (motivo === 'conexion_interrumpida') return 'conexión interrumpida';
  if (motivo === 'lecturas_incompletas') return 'lecturas incompletas';
  return 'otro';
}

function mensajeError(capturado: unknown): string {
  return capturado instanceof Error ? capturado.message : String(capturado);
}

const estilosBase = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: '#0D0D0E' },
  contenido: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 36 },
  cabecera: { flexDirection: 'row', alignItems: 'center', gap: 14 },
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
  textosCabecera: { flex: 1 },
  titulo: { color: '#F4F4F5', fontSize: 21, fontWeight: '700' },
  estado: { color: '#66DFBD', fontSize: 11, fontWeight: '700', marginTop: 4 },
  bloque: {
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#2D2D31',
    borderRadius: 15,
    paddingHorizontal: 15,
    marginTop: 24,
  },
  dato: {
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#303034',
  },
  etiqueta: { color: '#85858C', fontSize: 10, fontWeight: '700' },
  valor: { color: '#F0F0F2', fontSize: 14, marginTop: 5 },
  etiquetaMotivo: {
    color: '#85858C',
    fontSize: 10,
    fontWeight: '700',
    marginTop: 24,
  },
  motivo: { color: '#D4D4D8', fontSize: 14, lineHeight: 21, marginTop: 8 },
  seccionDiagnostico: {
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#2D2D31',
    borderRadius: 15,
    padding: 15,
    marginTop: 24,
  },
  tituloSeccion: { color: '#F4F4F5', fontSize: 16, fontWeight: '700' },
  textoSecundario: {
    color: '#929299',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 7,
  },
  cargando: { marginVertical: 22 },
  confirmacion: { marginTop: 12 },
  textoConfirmacion: {
    color: '#D4D4D8',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 4,
  },
  boton: {
    minHeight: 45,
    backgroundColor: '#10A37F',
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 13,
    marginTop: 12,
  },
  botonSecundario: { backgroundColor: '#303034' },
  deshabilitado: { opacity: 0.45 },
  textoBoton: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  progreso: { alignItems: 'center', gap: 8, marginTop: 18 },
  textoProgreso: { color: '#D4D4D8', fontSize: 12, textAlign: 'center' },
  cancelar: { color: '#FF817A', fontSize: 12, fontWeight: '700' },
  error: { color: '#FF817A', fontSize: 12, lineHeight: 18, marginTop: 12 },
  advertencia: { color: '#E6B85C', fontSize: 12, lineHeight: 18, marginTop: 8 },
  resumen: { marginTop: 12 },
  resultadoPrincipal: { color: '#66DFBD', fontSize: 14, fontWeight: '700' },
});

export default DetalleCasoRecepcion;
