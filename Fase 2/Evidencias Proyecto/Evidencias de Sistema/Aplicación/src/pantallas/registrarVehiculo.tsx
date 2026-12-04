import { useEstilosTematicos } from '../tema/tokensTema';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import type { ClienteTaller } from '../clientes/TiposCliente';
import type { SesionTaller } from '../tipos/usuarioTaller';
import { useProteccionSalida } from '../componentes/ProteccionSalida';
import {
  crearVehiculo,
  actualizarVehiculo,
  normalizarPatente,
  obtenerVehiculo,
} from '../vehiculos/ServicioVehiculos';
import { useSesionEscanerObd } from '../escaner/ContextoEscanerObd';
import { ConectarEscaner } from './conectarEscaner';
import {
  consultarVehiculoVin,
  leerVinParaRegistro,
  camposRecibidosGetapi,
  compararVinFisico,
  ErrorConsultaVin,
} from '../vehiculos/RegistroVehiculoVin';
import { CAMPOS_GETAPI } from '../vehiculos/TiposVehiculo';
import type {
  TipoCombustible,
  VehiculoTaller,
  CampoGetapi,
} from '../vehiculos/TiposVehiculo';

interface Propiedades {
  sesion: SesionTaller;
  clienteInicialId?: string | null;
  alFinalizar: () => void;
  alVolver: () => void;
  alVehiculoRegistrado?: (vehiculo: VehiculoTaller) => void;
  etiquetaFinalizar?: string;
  vehiculoEditar?: VehiculoTaller;
  alGuardarEdicion?: (vehiculo: VehiculoTaller) => void;
}

export function RegistrarVehiculo({
  sesion,
  clienteInicialId,
  alFinalizar,
  alVolver,
  alVehiculoRegistrado,
  etiquetaFinalizar = 'Finalizar',
  vehiculoEditar,
  alGuardarEdicion,
}: Propiedades) {
  const estilos = useEstilosTematicos(estilosBase);
  const escaner = useSesionEscanerObd();
  const [conectando, establecerConectando] = useState(false);
  const lecturaPendiente = useRef(false);
  const [consultando, establecerConsultando] = useState(false);
  const [mostrarFicha, establecerMostrarFicha] = useState(!!vehiculoEditar);
  const [editandoFicha, establecerEditandoFicha] = useState(
    !!vehiculoEditar && !vehiculoEditar.camposGetapi?.length,
  );
  const [camposGetapi, establecerCamposGetapi] = useState<
    readonly CampoGetapi[]
  >(vehiculoEditar?.camposGetapi ?? []);
  const [mostrarVinFisico, establecerMostrarVinFisico] = useState(false);
  const [vinFisico, establecerVinFisico] = useState('');
  const [mensajeVinFisico, establecerMensajeVinFisico] = useState<
    string | null
  >(null);
  const confirmandoVin = useRef(false);
  const [vin, establecerVin] = useState<string | null>(
    vehiculoEditar?.vin ?? null,
  );
  const [avisoVin, establecerAvisoVin] = useState<string | null>(null);
  const [esperarHasta, establecerEsperarHasta] = useState(0);
  const [segundosEspera, establecerSegundosEspera] = useState(0);
  const [combustibleNoCubierto, establecerCombustibleNoCubierto] =
    useState(false);
  const [existente, establecerExistente] = useState<VehiculoTaller | null>(
    null,
  );
  const [cliente, establecerCliente] = useState<ClienteTaller | null>(null);
  const [busqueda, establecerBusqueda] = useState('');
  const [patente, establecerPatente] = useState(vehiculoEditar?.patente ?? '');
  const [marca, establecerMarca] = useState(vehiculoEditar?.marca ?? '');
  const [modelo, establecerModelo] = useState(vehiculoEditar?.modelo ?? '');
  const [anio, establecerAnio] = useState(
    vehiculoEditar?.anio?.toString() ?? '',
  );
  const [combustible, establecerCombustible] = useState<TipoCombustible | null>(
    vehiculoEditar?.combustible === 'gasolina' ||
      vehiculoEditar?.combustible === 'diesel'
      ? vehiculoEditar.combustible
      : null,
  );
  const [antecedentes, establecerAntecedentes] = useState(
    vehiculoEditar?.antecedentesVehiculo ?? '',
  );
  const [guardando, establecerGuardando] = useState(false);
  const [vehiculoCreado, establecerVehiculoCreado] = useState<string | null>(
    null,
  );
  const [error, establecerError] = useState<string | null>(null);
  const [consultaBloqueada, establecerConsultaBloqueada] = useState(false);
  const puedeCompletarFicha =
    !existente &&
    !combustibleNoCubierto &&
    !consultaBloqueada &&
    CAMPOS_GETAPI.some(
      campo => campo !== 'vin' && !camposGetapi.includes(campo),
    );
  const operacionEnCurso = useRef(false);
  const pantallaActiva = useRef(true);
  const busquedaClientes = useBusquedaClientes(
    busqueda,
    clienteInicialId ?? cliente?.id,
  );
  const { clientes, cargando: cargandoClientes } = busquedaClientes;
  const solicitarSalida = useProteccionSalida({
    ocupado: guardando || consultando,
    activa: !conectando,
    cambios:
      !vehiculoCreado &&
      (vin !== (vehiculoEditar?.vin ?? null) ||
        patente !== (vehiculoEditar?.patente ?? '') ||
        marca !== (vehiculoEditar?.marca ?? '') ||
        modelo !== (vehiculoEditar?.modelo ?? '') ||
        anio !== (vehiculoEditar?.anio?.toString() ?? '') ||
        combustible !== (vehiculoEditar?.combustible ?? null) ||
        antecedentes !== (vehiculoEditar?.antecedentesVehiculo ?? '')),
  });

  useEffect(() => {
    if (!esperarHasta) return;
    const actualizar = () =>
      establecerSegundosEspera(
        Math.max(0, Math.ceil((esperarHasta - Date.now()) / 1000)),
      );
    actualizar();
    const intervalo = setInterval(actualizar, 1000);
    return () => clearInterval(intervalo);
  }, [esperarHasta]);

  useEffect(() => {
    if (!conectando && lecturaPendiente.current) {
      lecturaPendiente.current = false;
      completarConVin(false).catch(() => undefined);
    }
    // retomo con la sesion ya actualizada al regresar de la conexion
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conectando]);

  async function completarConVin(reusarVin: boolean) {
    if (
      operacionEnCurso.current ||
      !cliente ||
      vehiculoEditar ||
      segundosEspera > 0
    )
      return;
    if (!reusarVin && !escaner.estaPreparado()) {
      establecerConectando(true);
      return;
    }
    operacionEnCurso.current = true;
    establecerConsultando(true);
    establecerError(null);
    establecerAvisoVin(reusarVin ? 'Consultando ficha...' : 'Leyendo VIN...');
    try {
      const leido =
        reusarVin && vin
          ? vin
          : await leerVinParaRegistro(escaner, () => !pantallaActiva.current);
      if (!pantallaActiva.current) return;
      // no mezclo la ficha anterior con un auto distinto que se conecto despues
      if (leido !== vin) {
        establecerConsultaBloqueada(false);
        establecerPatente('');
        establecerMarca('');
        establecerModelo('');
        establecerAnio('');
        establecerCombustible(null);
        establecerExistente(null);
        establecerCombustibleNoCubierto(false);
        establecerCamposGetapi([]);
        establecerVinFisico('');
        establecerMostrarVinFisico(false);
        establecerMensajeVinFisico(null);
      }
      establecerVin(leido);
      establecerMostrarFicha(true);
      establecerEditandoFicha(false);
      establecerAvisoVin('Consultando ficha...');
      const resultado = await consultarVehiculoVin(leido, cliente.id, sesion);
      if (!pantallaActiva.current) return;
      establecerConsultaBloqueada(false);
      if (resultado.estado === 'espera') {
        establecerEsperarHasta(Date.now() + resultado.segundos * 1000);
        establecerSegundosEspera(resultado.segundos);
        establecerAvisoVin(resultado.mensaje);
      } else if (resultado.estado === 'error') {
        establecerAvisoVin(resultado.mensaje);
      } else if (resultado.estado === 'existente') {
        const vehiculo = await obtenerVehiculo(resultado.vehiculoId);
        if (!pantallaActiva.current) return;
        if (
          !vehiculo ||
          vehiculo.clienteId !== cliente.id ||
          vehiculo.vin !== leido
        )
          throw new Error(
            'El vehículo cambió. Revisa su ficha antes de continuar.',
          );
        establecerExistente(vehiculo);
        establecerCamposGetapi(vehiculo.camposGetapi ?? []);
        establecerPatente(vehiculo.patente ?? '');
        establecerMarca(vehiculo.marca ?? '');
        establecerModelo(vehiculo.modelo ?? '');
        establecerAnio(vehiculo.anio?.toString() ?? '');
        establecerCombustible(
          vehiculo.combustible === 'gasolina' ||
            vehiculo.combustible === 'diesel'
            ? vehiculo.combustible
            : null,
        );
        establecerAntecedentes(vehiculo.antecedentesVehiculo ?? '');
        establecerAvisoVin(
          'Este vehículo ya está registrado para el cliente. Puedes utilizarlo sin crear otro.',
        );
      } else {
        const ficha = resultado.ficha;
        establecerExistente(null);
        establecerCamposGetapi(camposRecibidosGetapi(ficha));
        establecerPatente(ficha.patente ?? '');
        establecerMarca(ficha.marca ?? '');
        establecerModelo(ficha.modelo ?? '');
        establecerAnio(ficha.anio?.toString() ?? '');
        establecerCombustible(ficha.combustible);
        establecerCombustibleNoCubierto(ficha.combustibleNoCubierto);
        establecerAvisoVin(
          ficha.combustibleNoCubierto
            ? 'El combustible informado no está cubierto. Esta aplicación solo admite gasolina y diésel.'
            : [
                ficha.patente,
                ficha.marca,
                ficha.modelo,
                ficha.anio,
                ficha.combustible,
              ].some(dato => dato === null)
            ? 'La ficha recibida está incompleta. Completa los datos faltantes antes de guardar.'
            : 'Ficha recibida. Revisa los datos antes de guardar.',
        );
      }
    } catch (capturado) {
      if (pantallaActiva.current) {
        if (
          capturado instanceof ErrorConsultaVin &&
          !capturado.permiteIngresoManual
        )
          establecerConsultaBloqueada(true);
        establecerAvisoVin(null);
        establecerError(
          capturado instanceof Error
            ? capturado.message
            : 'No se pudo completar la ficha.',
        );
      }
    } finally {
      operacionEnCurso.current = false;
      if (pantallaActiva.current) establecerConsultando(false);
    }
  }

  useEffect(() => {
    pantallaActiva.current = true;
    return () => {
      pantallaActiva.current = false;
    };
  }, []);

  useEffect(() => {
    if (clienteInicialId && busquedaClientes.seleccionado)
      establecerCliente(busquedaClientes.seleccionado);
  }, [clienteInicialId, busquedaClientes.seleccionado]);
  const coincidencias = cliente ? [] : clientes;

  function seleccionarCliente(seleccionado: ClienteTaller) {
    establecerCliente(seleccionado);
    establecerBusqueda(seleccionado.nombre);
    establecerError(null);
  }

  function cambiarCliente() {
    if (operacionEnCurso.current) return;
    establecerCliente(null);
    establecerBusqueda('');
    registrarOtro();
  }

  function comprobarVinFisico() {
    if (!vin || operacionEnCurso.current || confirmandoVin.current) return;
    try {
      if (compararVinFisico(vin, vinFisico)) {
        establecerMensajeVinFisico('El VIN físico coincide con el VIN leído.');
        return;
      }
      establecerMensajeVinFisico('El VIN físico no coincide con el VIN leído.');
      confirmandoVin.current = true;
      Alert.alert(
        'El VIN no coincide',
        'Revisa lo escrito y la identificación del vehículo. Puedes cancelar el registro sin guardar datos.',
        [
          {
            text: 'Revisar VIN',
            style: 'cancel',
            onPress: () => {
              confirmandoVin.current = false;
            },
          },
          {
            text: 'Cancelar registro',
            style: 'destructive',
            onPress: () => {
              confirmandoVin.current = false;
              if (!pantallaActiva.current || operacionEnCurso.current) return;
              registrarOtro();
              alVolver();
            },
          },
        ],
        { cancelable: false },
      );
    } catch (capturado) {
      establecerMensajeVinFisico((capturado as Error).message);
    }
  }

  async function registrar() {
    if (
      operacionEnCurso.current ||
      confirmandoVin.current ||
      vehiculoCreado ||
      cargandoClientes ||
      busquedaClientes.error
    )
      return;
    if (!cliente) {
      establecerError('Selecciona el cliente dueño del vehículo.');
      return;
    }
    if (consultaBloqueada) return;
    if (existente) {
      establecerVehiculoCreado(
        [existente.marca, existente.modelo, existente.patente]
          .filter(Boolean)
          .join(' · '),
      );
      alVehiculoRegistrado?.(existente);
      return;
    }
    if (combustibleNoCubierto) {
      establecerError(
        'El combustible de este vehículo no está cubierto por la aplicación.',
      );
      return;
    }
    if (!patente.trim() || !marca.trim() || !modelo.trim()) {
      establecerError('Completa la patente, marca y modelo del vehículo.');
      return;
    }
    const anioNumero = Number(anio);
    if (
      !Number.isInteger(anioNumero) ||
      anioNumero < 1886 ||
      anioNumero > 2200
    ) {
      establecerError('Ingresa un año válido.');
      return;
    }
    if (!combustible) {
      establecerError('Selecciona gasolina o diésel.');
      return;
    }

    let patenteNormalizada: string;
    try {
      patenteNormalizada = normalizarPatente(patente);
    } catch (capturado) {
      establecerError((capturado as Error).message);
      return;
    }

    establecerError(null);
    operacionEnCurso.current = true;
    establecerGuardando(true);
    try {
      const entrada = {
        patente: patenteNormalizada,
        marca,
        modelo,
        anio: anioNumero,
        combustible,
        antecedentesVehiculo: antecedentes || null,
      };
      const vehiculo = vehiculoEditar
        ? await actualizarVehiculo(vehiculoEditar.id, entrada, sesion)
        : await crearVehiculo(
            {
              clienteId: cliente.id,
              vin,
              patente: patenteNormalizada,
              marca,
              modelo,
              anio: anioNumero,
              combustible,
              antecedentesVehiculo: antecedentes || null,
              ...(camposGetapi.length ? { camposGetapi } : {}),
            },
            sesion,
          );
      if (!pantallaActiva.current) return;
      if (vehiculoEditar) {
        alGuardarEdicion?.(vehiculo);
        return;
      }
      establecerVehiculoCreado(
        [vehiculo.marca, vehiculo.modelo, vehiculo.patente]
          .filter(Boolean)
          .join(' · '),
      );
      alVehiculoRegistrado?.(vehiculo);
    } catch (capturado) {
      if (pantallaActiva.current)
        establecerError(
          capturado instanceof Error
            ? capturado.message
            : 'No se pudo registrar el vehículo.',
        );
    } finally {
      operacionEnCurso.current = false;
      if (pantallaActiva.current) establecerGuardando(false);
    }
  }

  function registrarOtro() {
    establecerConsultaBloqueada(false);
    establecerVin(null);
    establecerMostrarFicha(false);
    establecerEditandoFicha(false);
    establecerCamposGetapi([]);
    establecerVinFisico('');
    establecerMostrarVinFisico(false);
    establecerMensajeVinFisico(null);
    establecerAvisoVin(null);
    establecerExistente(null);
    establecerCombustibleNoCubierto(false);
    establecerPatente('');
    establecerMarca('');
    establecerModelo('');
    establecerAnio('');
    establecerCombustible(null);
    establecerAntecedentes('');
    establecerVehiculoCreado(null);
    establecerError(null);
  }

  if (conectando)
    return (
      <ConectarEscaner
        alVolver={() => {
          lecturaPendiente.current = false;
          establecerConectando(false);
        }}
        alPreparado={() => {
          lecturaPendiente.current = true;
          establecerConectando(false);
        }}
      />
    );

  if (vehiculoCreado) {
    return (
      <View style={estilos.pantalla}>
        <View style={estilos.contenidoConfirmacion}>
          <Cabecera alVolver={alFinalizar} />
          <View style={estilos.confirmacion}>
            <Text style={estilos.tituloConfirmacion}>
              {existente ? 'Vehículo disponible' : 'Vehículo registrado'}
            </Text>
            <Text style={estilos.nombreConfirmacion}>{vehiculoCreado}</Text>
            <Text style={estilos.clienteConfirmacion}>{cliente?.nombre}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={registrarOtro}
            style={({ pressed }) => [
              estilos.boton,
              pressed && estilos.presionado,
            ]}
          >
            <Text style={estilos.textoBoton}>Registrar otro vehículo</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={alFinalizar}
            style={({ pressed }) => [
              estilos.botonSecundario,
              pressed && estilos.presionado,
            ]}
          >
            <Text style={estilos.textoBotonSecundario}>
              {etiquetaFinalizar}
            </Text>
          </Pressable>
        </View>
      </View>
    );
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
          titulo={vehiculoEditar ? 'Editar vehículo' : 'Registrar vehículo'}
        />

        <Text style={estilos.etiqueta}>Cliente</Text>
        {cliente ? (
          <View style={estilos.clienteSeleccionado}>
            <View style={estilos.datosCliente}>
              <Text style={estilos.nombreCliente}>{cliente.nombre}</Text>
              <Text style={estilos.contactoCliente}>
                {cliente.telefono || cliente.correo || 'Sin datos de contacto'}
              </Text>
            </View>
            {!clienteInicialId ? (
              <Pressable
                accessibilityRole="button"
                disabled={guardando || consultando}
                onPress={cambiarCliente}
              >
                <Text style={estilos.cambiarCliente}>Cambiar</Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <>
            <View style={estilos.buscador}>
              <TextInput
                accessibilityLabel="Buscar cliente"
                editable={!guardando && !consultando}
                maxLength={120}
                onChangeText={establecerBusqueda}
                placeholder="Buscar por nombre, correo o teléfono"
                placeholderTextColor="#77777F"
                style={estilos.entradaBuscador}
                value={busqueda}
              />
              {cargandoClientes ? (
                <ActivityIndicator color="#287FFF" size="small" />
              ) : null}
            </View>
            {!cargandoClientes && coincidencias.length > 0 ? (
              <View style={estilos.resultados}>
                {coincidencias.map(item => (
                  <Pressable
                    accessibilityRole="button"
                    key={item.id}
                    disabled={guardando || consultando}
                    onPress={() => seleccionarCliente(item)}
                    style={({ pressed }) => [
                      estilos.resultadoCliente,
                      pressed && estilos.presionado,
                    ]}
                  >
                    <Text style={estilos.nombreResultado}>{item.nombre}</Text>
                    <Text style={estilos.contactoResultado}>
                      {item.telefono || item.correo || 'Sin datos de contacto'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            {!cargandoClientes && clientes.length === 0 ? (
              <Text style={estilos.sinResultados}>
                Todavía no hay clientes registrados.
              </Text>
            ) : null}
            {!cargandoClientes &&
            clientes.length > 0 &&
            coincidencias.length === 0 ? (
              <Text style={estilos.sinResultados}>
                No encontramos un cliente con esos datos.
              </Text>
            ) : null}
          </>
        )}

        <View style={estilos.separador} />
        {!cliente && !cargandoClientes && !busquedaClientes.error ? (
          <View style={estilos.fila}>
            {busquedaClientes.pagina > 0 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  busquedaClientes.establecerPagina(actual => actual - 1)
                }
              >
                <Text style={estilos.cambiarCliente}>Anteriores</Text>
              </Pressable>
            ) : null}
            {busquedaClientes.haySiguiente ? (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  busquedaClientes.establecerPagina(actual => actual + 1)
                }
              >
                <Text style={estilos.cambiarCliente}>Más clientes</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {busquedaClientes.error ? (
          <>
            <Text accessibilityRole="alert" style={estilos.error}>
              {busquedaClientes.error}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={busquedaClientes.reintentar}
            >
              <Text style={estilos.cambiarCliente}>Reintentar consulta</Text>
            </Pressable>
          </>
        ) : null}

        {!vehiculoEditar ? (
          <>
            <Pressable
              accessibilityRole="button"
              disabled={
                !cliente || consultando || guardando || segundosEspera > 0
              }
              onPress={() => completarConVin(false)}
              style={[
                estilos.boton,
                (!cliente || consultando || guardando || segundosEspera > 0) &&
                  estilos.deshabilitado,
              ]}
            >
              {consultando ? <ActivityIndicator color="#FFFFFF" /> : null}
              <Text style={estilos.textoBoton}>
                {consultando ? 'Completando ficha...' : 'Leer VIN del escáner'}
              </Text>
            </Pressable>
            {avisoVin ? (
              <Text accessibilityLiveRegion="polite" style={estilos.avisoVin}>
                {avisoVin}
              </Text>
            ) : null}
            {vin && !consultando && !existente ? (
              <Pressable
                accessibilityRole="button"
                disabled={guardando || segundosEspera > 0}
                onPress={() => completarConVin(true)}
                style={estilos.botonSecundario}
              >
                <Text style={estilos.textoBotonSecundario}>
                  {segundosEspera > 0
                    ? `Consultar ficha en ${segundosEspera} s`
                    : 'Volver a consultar ficha'}
                </Text>
              </Pressable>
            ) : null}
            {!mostrarFicha ? (
              <Pressable
                accessibilityRole="button"
                disabled={consultando || guardando}
                onPress={() => {
                  establecerMostrarFicha(true);
                  establecerEditandoFicha(true);
                }}
                style={estilos.botonSecundario}
              >
                <Text style={estilos.textoBotonSecundario}>
                  Registrar manualmente
                </Text>
              </Pressable>
            ) : null}
          </>
        ) : null}

        {mostrarFicha ? (
          <View style={estilos.ficha}>
            {!editandoFicha ? (
              <View style={estilos.grillaFicha}>
                <DatoFicha
                  etiqueta="VIN"
                  valor={vin || 'No obtenido'}
                  completo
                />
                <DatoFicha etiqueta="Patente" valor={patente} />
                <DatoFicha etiqueta="Año" valor={anio} />
                <DatoFicha etiqueta="Marca" valor={marca} />
                <DatoFicha etiqueta="Modelo" valor={modelo} />
                <DatoFicha
                  etiqueta="Combustible"
                  valor={
                    combustibleNoCubierto
                      ? 'No cubierto'
                      : combustible === 'gasolina'
                      ? 'Gasolina'
                      : combustible === 'diesel'
                      ? 'Diésel'
                      : ''
                  }
                />
              </View>
            ) : (
              <>
                <View style={estilos.vinEnEdicion}>
                  <DatoFicha
                    etiqueta="VIN"
                    valor={vin || 'No obtenido'}
                    completo
                  />
                </View>
                <View style={estilos.fila}>
                  <Campo
                    etiqueta="Patente"
                    soloLectura={camposGetapi.includes('patente')}
                    deshabilitado={guardando || consultando || !!existente}
                    valor={patente}
                    alCambiar={texto =>
                      establecerPatente(
                        texto.replace(/[a-z]/g, letra => letra.toUpperCase()),
                      )
                    }
                    placeholder="BCDF12 / AB1234"
                    mitad
                    mayusculas
                  />
                  <Campo
                    etiqueta="Año"
                    soloLectura={camposGetapi.includes('anio')}
                    deshabilitado={guardando || consultando || !!existente}
                    valor={anio}
                    alCambiar={establecerAnio}
                    placeholder="2021"
                    teclado="number-pad"
                    mitad
                  />
                </View>
                <View style={estilos.fila}>
                  <Campo
                    etiqueta="Marca"
                    soloLectura={camposGetapi.includes('marca')}
                    deshabilitado={guardando || consultando || !!existente}
                    valor={marca}
                    alCambiar={establecerMarca}
                    placeholder="Toyota"
                    mitad
                  />
                  <Campo
                    etiqueta="Modelo"
                    soloLectura={camposGetapi.includes('modelo')}
                    deshabilitado={guardando || consultando || !!existente}
                    valor={modelo}
                    alCambiar={establecerModelo}
                    placeholder="Hilux"
                    mitad
                  />
                </View>

                {camposGetapi.includes('combustible') ? (
                  <View style={estilos.vinEnEdicion}>
                    <DatoFicha
                      etiqueta="Combustible"
                      valor={combustible === 'gasolina' ? 'Gasolina' : 'Diésel'}
                      completo
                    />
                  </View>
                ) : (
                  <>
                    <Text style={estilos.etiqueta}>Combustible</Text>
                    <View style={estilos.opcionesCombustible}>
                      {(['gasolina', 'diesel'] as const).map(opcion => {
                        const activa = combustible === opcion;
                        return (
                          <Pressable
                            accessibilityRole="radio"
                            accessibilityState={{ checked: activa }}
                            key={opcion}
                            disabled={
                              guardando ||
                              consultando ||
                              !!existente ||
                              combustibleNoCubierto
                            }
                            onPress={() => establecerCombustible(opcion)}
                            style={[
                              estilos.combustible,
                              activa && estilos.combustibleActivo,
                            ]}
                          >
                            <Text
                              style={[
                                estilos.textoCombustible,
                                activa && estilos.textoCombustibleActivo,
                              ]}
                            >
                              {opcion === 'gasolina' ? 'Gasolina' : 'Diésel'}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </>
                )}
              </>
            )}

            {puedeCompletarFicha ? (
              <Pressable
                accessibilityRole="button"
                disabled={guardando || consultando}
                onPress={() => establecerEditandoFicha(actual => !actual)}
                style={estilos.botonSecundario}
              >
                <Text style={estilos.textoBotonSecundario}>
                  {editandoFicha
                    ? 'Ver resumen'
                    : camposGetapi.length
                    ? 'Completar datos faltantes'
                    : vehiculoEditar
                    ? 'Editar datos'
                    : 'Completar ficha manualmente'}
                </Text>
              </Pressable>
            ) : null}

            {!existente ? (
              <>
                <Text style={estilos.etiqueta}>Antecedentes (opcional)</Text>
                <TextInput
                  accessibilityLabel="Antecedentes"
                  editable={!guardando && !consultando && !existente}
                  multiline
                  onChangeText={establecerAntecedentes}
                  placeholder="Información útil informada por el cliente"
                  placeholderTextColor="#77777F"
                  style={estilos.areaTexto}
                  textAlignVertical="top"
                  value={antecedentes}
                />
              </>
            ) : (
              <View style={estilos.vinEnEdicion}>
                <DatoFicha
                  etiqueta="Antecedentes"
                  valor={antecedentes || 'Sin antecedentes'}
                  completo
                />
              </View>
            )}

            {vin && !vehiculoEditar ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  disabled={consultando || guardando}
                  onPress={() => establecerMostrarVinFisico(actual => !actual)}
                  style={estilos.botonSecundario}
                >
                  <Text style={estilos.textoBotonSecundario}>
                    {mostrarVinFisico
                      ? 'Ocultar comprobación VIN'
                      : 'Comprobar VIN físico (opcional)'}
                  </Text>
                </Pressable>
                {mostrarVinFisico ? (
                  <View style={estilos.comprobacionVin}>
                    <Text style={estilos.etiqueta}>
                      VIN observado en el vehículo
                    </Text>
                    <TextInput
                      accessibilityLabel="VIN físico"
                      value={vinFisico}
                      autoCapitalize="characters"
                      autoCorrect={false}
                      editable={!consultando && !guardando}
                      onChangeText={texto => {
                        establecerVinFisico(texto);
                        establecerMensajeVinFisico(null);
                      }}
                      placeholder="Escribe los 17 caracteres"
                      placeholderTextColor="#77777F"
                      style={estilos.entrada}
                    />
                    <Pressable
                      accessibilityRole="button"
                      disabled={consultando || guardando}
                      onPress={comprobarVinFisico}
                      style={estilos.botonSecundario}
                    >
                      <Text style={estilos.textoBotonSecundario}>
                        Comparar VIN
                      </Text>
                    </Pressable>
                    {mensajeVinFisico ? (
                      <Text
                        accessibilityLiveRegion="polite"
                        style={estilos.avisoVin}
                      >
                        {mensajeVinFisico}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </>
            ) : null}

            <Pressable
              accessibilityRole="button"
              disabled={
                guardando ||
                consultando ||
                cargandoClientes ||
                consultaBloqueada ||
                combustibleNoCubierto
              }
              onPress={registrar}
              style={({ pressed }) => [
                estilos.boton,
                pressed && estilos.presionado,
                (guardando ||
                  consultando ||
                  cargandoClientes ||
                  consultaBloqueada ||
                  combustibleNoCubierto) &&
                  estilos.deshabilitado,
              ]}
            >
              {guardando ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : null}
              <Text style={estilos.textoBoton}>
                {guardando
                  ? 'Guardando...'
                  : existente
                  ? 'Usar este vehículo'
                  : vehiculoEditar
                  ? 'Guardar cambios'
                  : 'Registrar vehículo'}
              </Text>
            </Pressable>
          </View>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={estilos.error}>
            {error}
          </Text>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function DatoFicha({
  etiqueta,
  valor,
  completo = false,
}: {
  etiqueta: string;
  valor: string;
  completo?: boolean;
}) {
  const estilos = useEstilosTematicos(estilosBase);
  return (
    <View style={[estilos.datoFicha, completo && estilos.datoFichaCompleto]}>
      <Text style={estilos.etiquetaDato}>{etiqueta}</Text>
      <Text
        selectable
        testID={`resumen-${etiqueta}`}
        style={[
          estilos.valorDato,
          etiqueta === 'VIN' && estilos.valorVin,
          !valor.trim() && estilos.datoPendiente,
        ]}
      >
        {valor.trim() || 'Pendiente'}
      </Text>
    </View>
  );
}

function Cabecera({
  alVolver,
  titulo = 'Registrar vehículo',
}: {
  alVolver: () => void;
  titulo?: string;
}) {
  const estilos = useEstilosTematicos(estilosBase);
  return (
    <View style={estilos.cabecera}>
      <Pressable
        accessibilityLabel="Volver"
        accessibilityRole="button"
        onPress={alVolver}
        style={estilos.volver}
      >
        <Text style={estilos.flechaVolver}>‹</Text>
      </Pressable>
      <Text style={estilos.titulo}>{titulo}</Text>
    </View>
  );
}

function Campo({
  etiqueta,
  valor,
  alCambiar,
  placeholder,
  teclado,
  mitad,
  mayusculas,
  deshabilitado,
  soloLectura,
}: {
  etiqueta: string;
  valor: string;
  alCambiar: (texto: string) => void;
  placeholder: string;
  teclado?: 'number-pad';
  mitad?: boolean;
  mayusculas?: boolean;
  deshabilitado?: boolean;
  soloLectura?: boolean;
}) {
  const estilos = useEstilosTematicos(estilosBase);
  return (
    <View style={mitad ? estilos.campoMitad : estilos.campo}>
      <Text style={estilos.etiqueta}>{etiqueta}</Text>
      {soloLectura ? (
        <Text selectable style={estilos.valorDato}>
          {valor || 'Pendiente'}
        </Text>
      ) : (
        <TextInput
          editable={!deshabilitado}
          accessibilityLabel={etiqueta}
          autoCapitalize={mayusculas ? 'characters' : 'words'}
          keyboardType={teclado}
          onChangeText={alCambiar}
          placeholder={placeholder}
          placeholderTextColor="#77777F"
          style={estilos.entrada}
          value={valor}
        />
      )}
    </View>
  );
}

const estilosBase = StyleSheet.create({
  ficha: { marginTop: 20 },
  comprobacionVin: { marginTop: 16 },
  grillaFicha: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  datoFicha: {
    flexBasis: '46%',
    flexGrow: 1,
    minWidth: 120,
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#303034',
    borderRadius: 12,
    padding: 14,
  },
  datoFichaCompleto: { flexBasis: '100%' },
  etiquetaDato: { color: '#85858C', fontSize: 12, marginBottom: 6 },
  valorDato: { color: '#F4F4F5', fontSize: 16, fontWeight: '600' },
  valorVin: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 16,
    letterSpacing: 0.5,
  },
  datoPendiente: { color: '#85858C', fontWeight: '400' },
  vinEnEdicion: { flexDirection: 'row', marginBottom: 16 },
  avisoVin: { color: '#85858C', fontSize: 12, lineHeight: 18, marginTop: 10 },
  pantalla: { flex: 1, backgroundColor: '#0D0D0E' },
  desplazamiento: { flex: 1 },
  contenido: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 36 },
  contenidoConfirmacion: { flex: 1, paddingHorizontal: 20, paddingTop: 20 },
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 25,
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
  titulo: { color: '#F4F4F5', fontSize: 22, fontWeight: '700' },
  etiqueta: {
    color: '#A1A1AA',
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 7,
  },
  buscador: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#303034',
    borderRadius: 12,
    paddingRight: 13,
  },
  entradaBuscador: {
    flex: 1,
    color: '#F4F4F5',
    paddingHorizontal: 13,
    fontSize: 14,
  },
  resultados: {
    borderWidth: 1,
    borderColor: '#303034',
    borderRadius: 12,
    overflow: 'hidden',
    marginTop: 8,
  },
  resultadoCliente: {
    backgroundColor: '#171719',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#303034',
    paddingHorizontal: 13,
    paddingVertical: 12,
  },
  nombreResultado: { color: '#F4F4F5', fontSize: 13, fontWeight: '700' },
  contactoResultado: { color: '#85858C', fontSize: 11, marginTop: 3 },
  clienteSeleccionado: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#2D2D31',
    borderRadius: 12,
    padding: 13,
  },
  datosCliente: { flex: 1 },
  nombreCliente: { color: '#F4F4F5', fontSize: 14, fontWeight: '700' },
  contactoCliente: { color: '#85858C', fontSize: 11, marginTop: 4 },
  cambiarCliente: { color: '#5BE0BB', fontSize: 12, fontWeight: '700' },
  sinResultados: { color: '#85858C', fontSize: 12, marginTop: 10 },
  separador: { height: 1, backgroundColor: '#29292D', marginVertical: 24 },
  fila: { flexDirection: 'row', gap: 10 },
  campo: { marginBottom: 16 },
  campoMitad: { flex: 1, marginBottom: 16 },
  entrada: {
    minHeight: 50,
    color: '#F4F4F5',
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#303034',
    borderRadius: 12,
    paddingHorizontal: 13,
    fontSize: 14,
  },
  opcionesCombustible: { flexDirection: 'row', gap: 10, marginBottom: 18 },
  combustible: {
    flex: 1,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#303034',
    borderRadius: 12,
  },
  combustibleActivo: { backgroundColor: '#153B32', borderColor: '#13C296' },
  textoCombustible: { color: '#A1A1AA', fontSize: 13, fontWeight: '700' },
  textoCombustibleActivo: { color: '#75E4C5' },
  areaTexto: {
    minHeight: 92,
    maxHeight: 160,
    color: '#F4F4F5',
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#303034',
    borderRadius: 12,
    padding: 13,
    fontSize: 13,
    marginTop: 16,
    marginBottom: 16,
  },
  error: { color: '#FF9C94', fontSize: 12, lineHeight: 18, marginBottom: 14 },
  boton: {
    minHeight: 52,
    flexDirection: 'row',
    gap: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#13C296',
    borderRadius: 13,
    marginTop: 5,
  },
  textoBoton: { color: '#061B15', fontSize: 14, fontWeight: '800' },
  botonSecundario: {
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#3F3F46',
    borderRadius: 13,
    marginTop: 12,
  },
  textoBotonSecundario: { color: '#E4E4E7', fontSize: 14, fontWeight: '700' },
  confirmacion: {
    backgroundColor: '#171719',
    borderWidth: 1,
    borderColor: '#2D2D31',
    borderRadius: 15,
    padding: 18,
    marginBottom: 20,
  },
  tituloConfirmacion: { color: '#75E4C5', fontSize: 14, fontWeight: '700' },
  nombreConfirmacion: { color: '#F4F4F5', fontSize: 17, marginTop: 8 },
  clienteConfirmacion: { color: '#85858C', fontSize: 12, marginTop: 6 },
  presionado: { opacity: 0.78 },
  deshabilitado: { opacity: 0.55 },
});

export default RegistrarVehiculo;
