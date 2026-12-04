import { useEstilosTematicos } from '../tema/tokensTema';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useBusquedaClientes } from '../clientes/usarBusquedaClientes';
import { useProteccionSalida } from '../componentes/ProteccionSalida';
import type { ClienteTaller } from '../clientes/TiposCliente';
import {
  prepararCasoRecepcion,
  type CasoRecepcion,
} from '../casos/ServicioCasosRecepcion';
import { crearCasoDiagnostico } from '../casos/ServicioCasosDiagnostico';
import type { SesionTaller } from '../tipos/usuarioTaller';
import { listarVehiculosCliente } from '../vehiculos/ServicioVehiculos';
import type { VehiculoTaller } from '../vehiculos/TiposVehiculo';
import type { BorradorOrdenTrabajo } from '../casos/BorradorOrdenTrabajo';

interface Propiedades {
  sesion: SesionTaller;
  alVolver: () => void;
  alCasoCreado: (caso: CasoRecepcion) => void;
  borrador: BorradorOrdenTrabajo;
  alActualizarBorrador: (cambios: Partial<BorradorOrdenTrabajo>) => void;
  alRegistrarCliente: () => void;
  alRegistrarVehiculo: (clienteId: string) => void;
}

export function NuevaOrdenTrabajo({
  sesion,
  alVolver,
  alCasoCreado,
  borrador,
  alActualizarBorrador,
  alRegistrarCliente,
  alRegistrarVehiculo,
}: Propiedades) {
  const estilos = useEstilosTematicos(estilosBase);
  const [vehiculos, establecerVehiculos] = useState<VehiculoTaller[]>([]);
  const [vehiculosDeClienteId, establecerVehiculosDeClienteId] = useState<
    string | null
  >(null);
  const [cargandoVehiculos, establecerCargandoVehiculos] = useState(false);
  const [guardando, establecerGuardando] = useState(false);
  const [error, establecerError] = useState<string | null>(null);
  const [errorVehiculos, establecerErrorVehiculos] = useState<string | null>(
    null,
  );
  const [intentoVehiculos, establecerIntentoVehiculos] = useState(0);
  const pantallaActiva = useRef(true);
  const operacionEnCurso = useRef(false);
  const casoCreado = useRef(false);
  const { busquedaCliente: busqueda, motivoIngreso: motivo } = borrador;
  const busquedaClientes = useBusquedaClientes(busqueda, borrador.clienteId);
  const {
    clientes,
    cargando: cargandoClientes,
    error: errorClientes,
    seleccionado: cliente,
  } = busquedaClientes;
  const solicitarSalida = useProteccionSalida({
    ocupado: guardando,
    cambios:
      !casoCreado.current &&
      Boolean(busqueda || motivo || borrador.clienteId || borrador.vehiculoId),
  });
  const clienteId = cliente?.id ?? null;
  const vehiculosActuales = vehiculosDeClienteId === clienteId ? vehiculos : [];
  const vehiculo =
    vehiculosActuales.find(
      item => item.id === borrador.vehiculoId && item.clienteId === clienteId,
    ) ?? null;
  const consultandoVehiculos =
    Boolean(clienteId) &&
    (cargandoVehiculos || vehiculosDeClienteId !== clienteId);

  useEffect(() => {
    pantallaActiva.current = true;
    return () => {
      pantallaActiva.current = false;
    };
  }, []);

  useEffect(() => {
    let activa = true;
    establecerVehiculos([]);
    establecerVehiculosDeClienteId(null);
    establecerErrorVehiculos(null);
    if (!clienteId) {
      establecerCargandoVehiculos(false);
      return;
    }
    establecerCargandoVehiculos(true);
    // al volver del registro leo sus autos, sin aceptar respuestas de un cliente anterior
    listarVehiculosCliente(clienteId)
      .then(resultado => {
        if (activa) establecerVehiculos(resultado);
      })
      .catch(capturado => {
        if (activa)
          establecerErrorVehiculos(
            capturado instanceof Error
              ? capturado.message
              : 'No se pudieron cargar los vehículos del cliente.',
          );
      })
      .finally(() => {
        if (activa) {
          establecerVehiculosDeClienteId(clienteId);
          establecerCargandoVehiculos(false);
        }
      });
    return () => {
      activa = false;
    };
  }, [clienteId, intentoVehiculos]);

  const coincidencias = cliente ? [] : clientes;

  function seleccionarCliente(seleccionado: ClienteTaller) {
    alActualizarBorrador({
      clienteId: seleccionado.id,
      busquedaCliente: seleccionado.nombre,
      vehiculoId: null,
    });
    establecerError(null);
  }

  function limpiarCliente() {
    alActualizarBorrador({
      clienteId: null,
      vehiculoId: null,
      busquedaCliente: '',
    });
    establecerError(null);
  }

  async function crearCaso() {
    if (
      operacionEnCurso.current ||
      casoCreado.current ||
      cargandoClientes ||
      consultandoVehiculos ||
      errorClientes ||
      errorVehiculos
    )
      return;
    if (!cliente) {
      establecerError('Selecciona un cliente registrado.');
      return;
    }
    if (!vehiculo) {
      establecerError('Selecciona uno de los vehículos del cliente.');
      return;
    }
    if (motivo.trim().length < 3) {
      establecerError('Describe brevemente el motivo de ingreso.');
      return;
    }
    establecerError(null);
    operacionEnCurso.current = true;
    establecerGuardando(true);
    try {
      const caso = await crearCasoDiagnostico(
        {
          vehiculoId: vehiculo.id,
          motivoIngreso: motivo,
        },
        sesion,
      );
      casoCreado.current = true;
      if (!pantallaActiva.current) return;
      alCasoCreado(prepararCasoRecepcion(caso, cliente, vehiculo));
    } catch (capturado) {
      if (pantallaActiva.current)
        establecerError(
          capturado instanceof Error
            ? capturado.message
            : 'No se pudo crear el caso de diagnóstico.',
        );
    } finally {
      operacionEnCurso.current = false;
      if (pantallaActiva.current) establecerGuardando(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={estilos.pantalla}
    >
      <ScrollView
        style={estilos.desplazamiento}
        contentContainerStyle={estilos.contenido}
        keyboardShouldPersistTaps="handled"
      >
        <Cabecera
          alVolver={() => solicitarSalida(alVolver)}
          deshabilitado={guardando}
        />

        <Text style={estilos.etiqueta}>Cliente</Text>
        <View style={estilos.buscador}>
          <TextInput
            accessibilityLabel="Buscar cliente"
            editable={!guardando}
            maxLength={120}
            onChangeText={texto => {
              alActualizarBorrador({
                busquedaCliente: texto,
                ...(texto !== cliente?.nombre
                  ? { clienteId: null, vehiculoId: null }
                  : {}),
              });
            }}
            placeholder="Buscar por nombre, correo o teléfono"
            placeholderTextColor="#77777F"
            style={estilos.entradaBuscador}
            value={busqueda}
          />
          {cargandoClientes ? (
            <ActivityIndicator color="#287FFF" size="small" />
          ) : null}
        </View>

        {cliente ? (
          <View style={estilos.clienteSeleccionado}>
            <View style={estilos.avatarCliente}>
              <Text style={estilos.inicialCliente}>
                {cliente.nombre.charAt(0).toUpperCase()}
              </Text>
            </View>
            <View style={estilos.datosCliente}>
              <Text style={estilos.nombreCliente}>{cliente.nombre}</Text>
              <Text style={estilos.contactoCliente}>
                {cliente.telefono || cliente.correo || 'Cliente registrado'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={guardando}
              onPress={limpiarCliente}
            >
              <Text style={estilos.cambiarCliente}>Cambiar</Text>
            </Pressable>
          </View>
        ) : null}

        {coincidencias.length > 0 ? (
          <View style={estilos.resultados}>
            {coincidencias.map(item => (
              <Pressable
                accessibilityRole="button"
                key={item.id}
                disabled={guardando || cargandoClientes}
                onPress={() => seleccionarCliente(item)}
                style={estilos.resultadoCliente}
              >
                <Text style={estilos.nombreResultado}>{item.nombre}</Text>
                <Text style={estilos.contactoResultado}>
                  {item.telefono || item.correo || 'Sin datos de contacto'}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {!cargandoClientes &&
        !errorClientes &&
        busqueda.trim() &&
        !cliente &&
        coincidencias.length === 0 ? (
          <Text style={estilos.sinResultados}>
            No encontramos un cliente con esos datos.
          </Text>
        ) : null}
        {!cliente && !cargandoClientes && !errorClientes ? (
          <View style={estilos.filaPaginas}>
            {busquedaClientes.pagina > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  busquedaClientes.establecerPagina(actual => actual - 1)
                }
              >
                <Text style={estilos.textoAcceso}>Anteriores</Text>
              </Pressable>
            ) : null}
            {busquedaClientes.haySiguiente ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  busquedaClientes.establecerPagina(actual => actual + 1)
                }
              >
                <Text style={estilos.textoAcceso}>Más clientes</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {!cargandoClientes &&
        !errorClientes &&
        !cliente &&
        coincidencias.length === 0 &&
        (busqueda.trim() || clientes.length === 0) ? (
          <Pressable
            accessibilityRole="button"
            disabled={guardando}
            onPress={alRegistrarCliente}
            style={estilos.accesoRegistro}
          >
            <Text style={estilos.textoAcceso}>Registrar cliente</Text>
          </Pressable>
        ) : null}
        {!cargandoClientes &&
        !errorClientes &&
        borrador.clienteId &&
        !cliente ? (
          <Text style={estilos.error}>
            El cliente seleccionado ya no está disponible. Busca otro cliente.
          </Text>
        ) : null}

        {cliente ? (
          <View style={estilos.tarjetaVehiculo}>
            <Text style={estilos.tituloTarjeta}>Vehículo</Text>
            {consultandoVehiculos ? (
              <ActivityIndicator color="#287FFF" />
            ) : errorVehiculos ? null : vehiculosActuales.length === 0 ? (
              <Text style={estilos.sinResultados}>
                Este cliente todavía no tiene vehículos registrados.
              </Text>
            ) : (
              <View style={estilos.listaVehiculos}>
                {vehiculosActuales.map(item => {
                  const activo = vehiculo?.id === item.id;
                  return (
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityState={{ checked: activo }}
                      key={item.id}
                      disabled={guardando}
                      onPress={() =>
                        alActualizarBorrador({ vehiculoId: item.id })
                      }
                      style={[
                        estilos.vehiculo,
                        activo && estilos.vehiculoActivo,
                      ]}
                    >
                      <View style={estilos.datosVehiculo}>
                        <Text style={estilos.nombreVehiculo}>
                          {[item.marca, item.modelo, item.anio]
                            .filter(Boolean)
                            .join(' ')}
                        </Text>
                        <Text style={estilos.patenteVehiculo}>
                          {item.patente || 'Sin patente'}
                        </Text>
                      </View>
                      <View
                        style={[estilos.radio, activo && estilos.radioActivo]}
                      />
                    </Pressable>
                  );
                })}
              </View>
            )}
            {!consultandoVehiculos && !errorVehiculos ? (
              <Pressable
                accessibilityRole="button"
                disabled={guardando}
                onPress={() => alRegistrarVehiculo(cliente.id)}
                style={estilos.accesoRegistro}
              >
                <Text style={estilos.textoAcceso}>Agregar vehículo</Text>
              </Pressable>
            ) : null}
            {!consultandoVehiculos &&
            !errorVehiculos &&
            borrador.vehiculoId &&
            !vehiculo ? (
              <Text style={estilos.error}>
                Selecciona un vehículo disponible de este cliente.
              </Text>
            ) : null}
          </View>
        ) : null}

        <Text style={estilos.etiqueta}>Motivo de ingreso</Text>
        <TextInput
          accessibilityLabel="Motivo de ingreso"
          multiline
          editable={!guardando}
          onChangeText={texto => alActualizarBorrador({ motivoIngreso: texto })}
          placeholder="Describe la consulta, la falla informada o el mantenimiento solicitado"
          placeholderTextColor="#77777F"
          style={estilos.areaTexto}
          textAlignVertical="top"
          value={motivo}
        />

        {error ? (
          <Text accessibilityRole="alert" style={estilos.error}>
            {error}
          </Text>
        ) : null}
        {errorClientes || errorVehiculos ? (
          <>
            <Text accessibilityRole="alert" style={estilos.error}>
              {errorClientes ?? errorVehiculos}
            </Text>
            <Pressable
              accessibilityRole="button"
              disabled={cargandoClientes || consultandoVehiculos}
              onPress={() => {
                if (errorClientes) busquedaClientes.reintentar();
                else establecerIntentoVehiculos(valor => valor + 1);
              }}
              style={estilos.accesoRegistro}
            >
              <Text style={estilos.textoAcceso}>Reintentar consulta</Text>
            </Pressable>
          </>
        ) : null}

        <Pressable
          accessibilityRole="button"
          disabled={
            cargandoClientes ||
            consultandoVehiculos ||
            guardando ||
            Boolean(errorClientes || errorVehiculos)
          }
          onPress={crearCaso}
          style={({ pressed }) => [
            estilos.boton,
            pressed && estilos.presionado,
            (cargandoClientes ||
              consultandoVehiculos ||
              guardando ||
              Boolean(errorClientes || errorVehiculos)) &&
              estilos.deshabilitado,
          ]}
        >
          {guardando ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : null}
          <Text style={estilos.textoBoton}>
            {guardando ? 'Creando caso...' : 'Crear caso'}
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Cabecera({
  alVolver,
  deshabilitado,
}: {
  alVolver: () => void;
  deshabilitado: boolean;
}) {
  const estilos = useEstilosTematicos(estilosBase);
  return (
    <View style={estilos.cabecera}>
      <Pressable
        accessibilityLabel="Volver"
        accessibilityRole="button"
        disabled={deshabilitado}
        onPress={alVolver}
        style={estilos.volver}
      >
        <Text style={estilos.flechaVolver}>‹</Text>
      </Pressable>
      <View>
        <Text style={estilos.seccion}>Recepción</Text>
        <Text style={estilos.titulo}>Nueva orden de trabajo</Text>
      </View>
    </View>
  );
}

const estilosBase = StyleSheet.create({
  pantalla: { flex: 1, backgroundColor: '#0D0D0E' },
  desplazamiento: { flex: 1 },
  filaPaginas: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  contenido: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 36 },
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 28,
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
  etiqueta: {
    color: '#929299',
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 8,
  },
  buscador: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#18181A',
    borderWidth: 1,
    borderColor: '#2D2D31',
    borderRadius: 12,
    paddingHorizontal: 13,
  },
  entradaBuscador: {
    flex: 1,
    color: '#F4F4F5',
    fontSize: 14,
    paddingVertical: 0,
  },
  clienteSeleccionado: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#10251F',
    borderWidth: 1,
    borderColor: '#176B56',
    borderRadius: 13,
    padding: 12,
    marginTop: 9,
  },
  avatarCliente: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#13C296',
  },
  inicialCliente: { color: '#052018', fontWeight: '800' },
  datosCliente: { flex: 1, marginHorizontal: 11 },
  nombreCliente: { color: '#F4F4F5', fontSize: 14, fontWeight: '700' },
  contactoCliente: { color: '#94A39E', fontSize: 11, marginTop: 3 },
  cambiarCliente: { color: '#4DDBB7', fontSize: 11, fontWeight: '700' },
  resultados: {
    backgroundColor: '#18181A',
    borderWidth: 1,
    borderColor: '#2D2D31',
    borderRadius: 12,
    marginTop: 6,
    overflow: 'hidden',
  },
  resultadoCliente: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#303034',
  },
  nombreResultado: { color: '#ECECEE', fontSize: 13, fontWeight: '600' },
  contactoResultado: { color: '#85858C', fontSize: 11, marginTop: 3 },
  sinResultados: { color: '#898990', fontSize: 12, marginTop: 8 },
  accesoRegistro: { alignSelf: 'flex-start', paddingVertical: 12 },
  textoAcceso: { color: '#4DDBB7', fontSize: 12, fontWeight: '700' },
  tarjetaVehiculo: {
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#2D2D31',
    borderRadius: 17,
    padding: 14,
    marginTop: 18,
  },
  tituloTarjeta: {
    color: '#13C296',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 13,
  },
  listaVehiculos: { gap: 9 },
  vehiculo: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1B1B1E',
    borderWidth: 1,
    borderColor: '#303034',
    borderRadius: 12,
    padding: 12,
  },
  vehiculoActivo: { backgroundColor: '#10251F', borderColor: '#13C296' },
  datosVehiculo: { flex: 1 },
  nombreVehiculo: { color: '#F0F0F2', fontSize: 13, fontWeight: '700' },
  patenteVehiculo: { color: '#8F8F97', fontSize: 11, marginTop: 4 },
  radio: {
    width: 17,
    height: 17,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: '#45454B',
  },
  radioActivo: {
    borderWidth: 5,
    borderColor: '#13C296',
    backgroundColor: '#CFFFF2',
  },
  areaTexto: {
    minHeight: 92,
    maxHeight: 160,
    color: '#F4F4F5',
    backgroundColor: '#18181A',
    borderWidth: 1,
    borderColor: '#2D2D31',
    borderRadius: 12,
    padding: 13,
    fontSize: 13,
    lineHeight: 18,
  },
  error: { color: '#FF9C94', fontSize: 12, lineHeight: 18, marginTop: 13 },
  boton: {
    minHeight: 52,
    flexDirection: 'row',
    gap: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#13C296',
    borderRadius: 13,
    marginTop: 24,
  },
  textoBoton: { color: '#061B15', fontSize: 14, fontWeight: '800' },
  presionado: { opacity: 0.78 },
  deshabilitado: { opacity: 0.55 },
});

export default NuevaOrdenTrabajo;
