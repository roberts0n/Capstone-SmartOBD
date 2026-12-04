import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useEstilosTematicos } from '../tema/tokensTema';
import { useProteccionSalida } from '../componentes/ProteccionSalida';
import {
  gestionarIntegrante,
  obtenerGestionIntegrante,
  type GestionIntegrante,
  type RolPersonalRegistrable,
} from '../servicios/personalTaller';

interface Propiedades {
  usuarioId: string;
  alVolver: () => void;
}

export function GestionarIntegrante({ usuarioId, alVolver }: Propiedades) {
  const estilos = useEstilosTematicos(estilosBase);
  const [gestion, establecerGestion] = useState<GestionIntegrante | null>(null);
  const [cargando, establecerCargando] = useState(true);
  const [ocupado, establecerOcupado] = useState(false);
  const [nombre, establecerNombre] = useState('');
  const [rol, establecerRol] = useState<RolPersonalRegistrable>('recepcion');
  const [especialidad, establecerEspecialidad] = useState('');
  const [desactivando, establecerDesactivando] = useState(false);
  const [restableciendo, establecerRestableciendo] = useState(false);
  const [temporal, establecerTemporal] = useState('');
  const [confirmacion, establecerConfirmacion] = useState('');
  const [sustitutos, establecerSustitutos] = useState<Record<string, string>>(
    {},
  );
  const [seleccionando, establecerSeleccionando] = useState<string | null>(
    null,
  );
  const [error, establecerError] = useState<string | null>(null);
  const [mensaje, establecerMensaje] = useState<string | null>(null);
  const montada = useRef(true);
  const operacion = useRef(false);
  const versionCarga = useRef(0);
  const integrante = gestion?.integrante;
  const cambios =
    !!integrante &&
    (nombre !== integrante.nombre ||
      rol !== integrante.rol ||
      especialidad !== (integrante.especialidad ?? ''));
  const solicitarSalida = useProteccionSalida({
    ocupado: ocupado || cargando,
    cambios: cambios || desactivando || restableciendo,
  });

  function completarFormulario(datos: GestionIntegrante) {
    establecerGestion(datos);
    establecerNombre(datos.integrante.nombre);
    establecerRol(datos.integrante.rol as RolPersonalRegistrable);
    establecerEspecialidad(datos.integrante.especialidad ?? '');
    establecerSustitutos({});
    establecerDesactivando(false);
    establecerRestableciendo(false);
    establecerTemporal('');
    establecerConfirmacion('');
    establecerSeleccionando(null);
  }
  async function cargar() {
    const version = ++versionCarga.current;
    establecerCargando(true);
    establecerError(null);
    try {
      const datos = await obtenerGestionIntegrante(usuarioId);
      if (montada.current && version === versionCarga.current)
        completarFormulario(datos);
    } catch (e) {
      if (montada.current && version === versionCarga.current)
        establecerError((e as Error).message);
    } finally {
      if (montada.current && version === versionCarga.current)
        establecerCargando(false);
    }
  }
  useEffect(() => {
    montada.current = true;
    cargar().catch(() => undefined);
    return () => {
      montada.current = false;
    };
    // la ficha se vuelve a leer cuando cambiamos de integrante
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usuarioId]);

  async function ejecutar(accion: Parameters<typeof gestionarIntegrante>[1]) {
    if (operacion.current || cargando || !gestion) return;
    establecerError(null);
    establecerMensaje(null);
    if (
      accion === 'editar' &&
      (nombre.trim().length < 2 || nombre.trim().length > 120)
    ) {
      establecerError('Ingresa un nombre de entre 2 y 120 caracteres.');
      return;
    }
    if (
      accion === 'restablecer_password' &&
      (temporal.length < 8 ||
        temporal.length > 128 ||
        temporal !== confirmacion)
    ) {
      establecerError(
        'Usa una contraseña de entre 8 y 128 caracteres y confirma el mismo valor.',
      );
      return;
    }
    if (
      accion === 'desactivar' &&
      gestion.integrante.rol === 'recepcion' &&
      gestion.casos.length
    ) {
      establecerError(
        'Recepción conserva casos abiertos a su cargo. Resuélvelos antes de desactivar.',
      );
      return;
    }
    if (accion === 'desactivar' && gestion.casos.some(c => !sustitutos[c.id])) {
      establecerError('Selecciona un sustituto para cada caso pendiente.');
      return;
    }
    operacion.current = true;
    establecerOcupado(true);
    try {
      const datos =
        accion === 'editar'
          ? {
              nombre: nombre.trim(),
              rol,
              especialidad:
                rol === 'mecanico' ? especialidad.trim() || null : null,
            }
          : accion === 'desactivar'
          ? {
              reasignaciones: gestion.casos.map(c => ({
                casoId: c.id,
                mecanicoId: sustitutos[c.id],
              })),
            }
          : accion === 'restablecer_password'
          ? { contrasenaTemporal: temporal }
          : {};
      const resultado = await gestionarIntegrante(usuarioId, accion, datos);
      if (!montada.current) return;
      establecerMensaje(resultado);
      establecerTemporal('');
      establecerConfirmacion('');
      await cargar();
    } catch (e) {
      if (montada.current) establecerError((e as Error).message);
    } finally {
      operacion.current = false;
      if (montada.current) establecerOcupado(false);
    }
  }
  function boton(
    texto: string,
    alPresionar: () => void,
    deshabilitado = false,
    secundario = false,
    peligro = false,
  ) {
    return (
      <Pressable
        accessibilityRole="button"
        disabled={deshabilitado || ocupado || cargando}
        onPress={alPresionar}
        style={({ pressed }) => [
          estilos.boton,
          secundario && estilos.botonSecundario,
          peligro && estilos.botonPeligro,
          (deshabilitado || ocupado || cargando) && estilos.deshabilitado,
          pressed && estilos.presionado,
        ]}
      >
        <Text
          style={[estilos.textoBoton, secundario && estilos.textoSecundario]}
        >
          {texto}
        </Text>
      </Pressable>
    );
  }
  const bloqueoRecepcion =
    integrante?.rol === 'recepcion' && !!gestion?.casos.length;

  return (
    <KeyboardAvoidingView
      style={estilos.pantalla}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={estilos.contenido}
        keyboardShouldPersistTaps="handled"
      >
        <View style={estilos.cabecera}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Volver al equipo"
            onPress={() => solicitarSalida(alVolver)}
            style={estilos.volver}
          >
            <Text style={estilos.flecha}>‹</Text>
          </Pressable>
          <Text style={estilos.titulo}>Gestionar integrante</Text>
        </View>
        {cargando ? <ActivityIndicator color="#287FFF" /> : null}
        {mensaje ? (
          <Text accessibilityLiveRegion="polite" style={estilos.exito}>
            {mensaje}
          </Text>
        ) : null}
        {gestion && !cargando ? (
          <>
            <View style={estilos.tarjeta}>
              <View style={estilos.fila}>
                <Text style={estilos.nombre}>{integrante?.nombre}</Text>
                <Text style={estilos.estado}>
                  {integrante?.activo ? 'Activo' : 'Inactivo'}
                </Text>
              </View>
              <Text style={estilos.etiqueta}>Nombre</Text>
              <TextInput
                accessibilityLabel="Nombre del integrante"
                value={nombre}
                onChangeText={establecerNombre}
                maxLength={120}
                editable={!ocupado && !desactivando && !restableciendo}
                style={estilos.entrada}
              />
              <Text style={estilos.etiqueta}>Rol</Text>
              <View style={estilos.fila}>
                {(['recepcion', 'mecanico'] as const).map(opcion => (
                  <Pressable
                    key={opcion}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: rol === opcion }}
                    disabled={ocupado || desactivando || restableciendo}
                    onPress={() => {
                      establecerRol(opcion);
                      if (opcion === 'recepcion') establecerEspecialidad('');
                    }}
                    style={[
                      estilos.opcion,
                      rol === opcion && estilos.opcionActiva,
                    ]}
                  >
                    <Text style={estilos.texto}>
                      {opcion === 'recepcion' ? 'Recepción' : 'Mecánico'}
                    </Text>
                  </Pressable>
                ))}
              </View>
              {rol === 'mecanico' ? (
                <>
                  <Text style={estilos.etiqueta}>Especialidad</Text>
                  <TextInput
                    accessibilityLabel="Especialidad"
                    value={especialidad}
                    onChangeText={establecerEspecialidad}
                    maxLength={120}
                    editable={!ocupado && !desactivando && !restableciendo}
                    style={estilos.entrada}
                  />
                </>
              ) : null}
              {cambios ? (
                <>
                  {boton('Guardar cambios', () => ejecutar('editar'))}
                  {boton(
                    'Descartar cambios',
                    () => completarFormulario(gestion),
                    false,
                    true,
                  )}
                </>
              ) : null}
            </View>
            {!cambios ? (
              <View style={estilos.tarjeta}>
                {desactivando ? (
                  <>
                    <Text style={estilos.nombre}>Desactivar cuenta</Text>
                    <Text style={estilos.detalle}>
                      {gestion.casos.length
                        ? 'Reasigna los casos pendientes para continuar.'
                        : 'La cuenta perderá el acceso. Se conservará su historial.'}
                    </Text>
                    {gestion.casos.length > 1
                      ? boton(
                          'Elegir sustituto para todos',
                          () => establecerSeleccionando('todos'),
                          false,
                          true,
                        )
                      : null}
                    {gestion.casos.map(c => {
                      const sustituto = gestion.mecanicos.find(
                        m => m.id === sustitutos[c.id],
                      );
                      return (
                        <View key={c.id} style={estilos.caso}>
                          <Text style={estilos.nombreCaso}>{c.vehiculo}</Text>
                          <Text style={estilos.detalle}>{c.motivo}</Text>
                          <Text style={estilos.estado}>
                            {c.estado === 'en_revision'
                              ? 'En revisión'
                              : 'Asignado'}
                          </Text>
                          {boton(
                            sustituto
                              ? `Sustituto: ${sustituto.nombre}`
                              : 'Elegir sustituto',
                            () => establecerSeleccionando(c.id),
                            false,
                            true,
                          )}
                        </View>
                      );
                    })}
                    {gestion.casos.length && !gestion.mecanicos.length ? (
                      <Text style={estilos.error}>
                        No hay otros mecánicos activos. Activa o registra un
                        sustituto antes de continuar.
                      </Text>
                    ) : null}
                    {boton(
                      'Confirmar desactivación',
                      () => ejecutar('desactivar'),
                      gestion.casos.some(c => !sustitutos[c.id]),
                      false,
                      true,
                    )}
                    {boton(
                      'Cancelar',
                      () => {
                        establecerDesactivando(false);
                        establecerSustitutos({});
                      },
                      false,
                      true,
                    )}
                  </>
                ) : restableciendo ? (
                  <>
                    <Text style={estilos.nombre}>Contraseña temporal</Text>
                    <Text style={estilos.detalle}>
                      Deberá iniciar sesión nuevamente y cambiarla al entrar.
                    </Text>
                    <TextInput
                      accessibilityLabel="Nueva contraseña temporal"
                      secureTextEntry
                      value={temporal}
                      onChangeText={establecerTemporal}
                      maxLength={128}
                      editable={!ocupado}
                      autoCapitalize="none"
                      style={estilos.entrada}
                    />
                    <Text style={estilos.etiqueta}>Confirmar contraseña</Text>
                    <TextInput
                      accessibilityLabel="Confirmar contraseña temporal"
                      secureTextEntry
                      value={confirmacion}
                      onChangeText={establecerConfirmacion}
                      maxLength={128}
                      editable={!ocupado}
                      autoCapitalize="none"
                      style={estilos.entrada}
                    />
                    {boton('Establecer contraseña temporal', () =>
                      ejecutar('restablecer_password'),
                    )}
                    {boton(
                      'Cancelar',
                      () => {
                        establecerRestableciendo(false);
                        establecerTemporal('');
                        establecerConfirmacion('');
                      },
                      false,
                      true,
                    )}
                  </>
                ) : (
                  <>
                    {integrante?.activo ? (
                      <>
                        {boton(
                          'Restablecer contraseña',
                          () => establecerRestableciendo(true),
                          false,
                          true,
                        )}
                        {boton(
                          'Desactivar cuenta',
                          () => establecerDesactivando(true),
                          bloqueoRecepcion,
                          false,
                          true,
                        )}
                        {bloqueoRecepcion ? (
                          <Text style={estilos.detalle}>
                            Tiene {gestion.casos.length} casos abiertos a su
                            cargo. Deben resolverse antes de desactivar la
                            cuenta.
                          </Text>
                        ) : null}
                      </>
                    ) : (
                      boton('Reactivar cuenta', () => ejecutar('reactivar'))
                    )}
                  </>
                )}
              </View>
            ) : null}
          </>
        ) : null}
        {ocupado ? <ActivityIndicator color="#287FFF" /> : null}
        {error ? (
          <>
            <Text accessibilityRole="alert" style={estilos.error}>
              {error}
            </Text>
            {boton('Volver a cargar', () => cargar(), false, true)}
          </>
        ) : null}
      </ScrollView>
      <Modal
        visible={seleccionando !== null}
        transparent
        animationType="slide"
        onRequestClose={() => establecerSeleccionando(null)}
      >
        <View style={estilos.fondoModal}>
          <View style={estilos.modal}>
            <Text style={estilos.nombre}>Elegir mecánico</Text>
            <ScrollView>
              {gestion?.mecanicos.map(m => (
                <Pressable
                  key={m.id}
                  accessibilityRole="button"
                  onPress={() => {
                    establecerSustitutos(actual =>
                      seleccionando === 'todos'
                        ? Object.fromEntries(
                            gestion.casos.map(c => [c.id, m.id]),
                          )
                        : { ...actual, [seleccionando!]: m.id },
                    );
                    establecerSeleccionando(null);
                  }}
                  style={estilos.candidato}
                >
                  <Text style={estilos.nombreCaso}>{m.nombre}</Text>
                  <Text style={estilos.detalle}>
                    {m.especialidad || 'Sin especialidad'} · {m.casosActivos}{' '}
                    casos activos
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            {boton(
              'Cancelar',
              () => establecerSeleccionando(null),
              false,
              true,
            )}
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const estilosBase = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: '#0D0D0E' },
  contenido: { padding: 20, paddingBottom: 36 },
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 24,
  },
  volver: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: '#171719',
  },
  flecha: { fontSize: 30, color: '#F4F4F5' },
  titulo: { fontSize: 22, fontWeight: '700', color: '#F4F4F5' },
  tarjeta: {
    padding: 18,
    borderRadius: 18,
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#303034',
    marginBottom: 16,
  },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  nombre: { color: '#F4F4F5', fontSize: 18, fontWeight: '700', flexShrink: 1 },
  texto: { color: '#F4F4F5', fontSize: 15 },
  estado: { color: '#85858C', fontSize: 13, marginVertical: 6 },
  etiqueta: { color: '#85858C', fontSize: 13, marginTop: 16, marginBottom: 8 },
  entrada: {
    backgroundColor: '#0D0D0E',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#303034',
    color: '#F4F4F5',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  opcion: {
    flex: 1,
    padding: 13,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#303034',
  },
  opcionActiva: { borderColor: '#287FFF', backgroundColor: '#071329' },
  boton: {
    marginTop: 14,
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: '#287FFF',
  },
  botonSecundario: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#303034',
  },
  botonPeligro: { backgroundColor: '#A92D3B' },
  textoBoton: { color: '#FFFFFF', fontWeight: '600', fontSize: 15 },
  textoSecundario: { color: '#F4F4F5' },
  presionado: { opacity: 0.75 },
  deshabilitado: { opacity: 0.45 },
  detalle: {
    color: '#85858C',
    fontSize: 14,
    lineHeight: 20,
    marginVertical: 8,
  },
  caso: {
    borderTopWidth: 1,
    borderTopColor: '#303034',
    paddingTop: 16,
    marginTop: 16,
  },
  nombreCaso: { color: '#F4F4F5', fontSize: 16, fontWeight: '600' },
  error: { color: '#FF7C8B', fontSize: 14, lineHeight: 20, marginVertical: 12 },
  exito: { color: '#43D6AE', fontSize: 14, lineHeight: 20, marginBottom: 16 },
  fondoModal: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  modal: {
    maxHeight: '75%',
    backgroundColor: '#171719',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 24,
    paddingBottom: 36,
  },
  candidato: {
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#303034',
  },
});
