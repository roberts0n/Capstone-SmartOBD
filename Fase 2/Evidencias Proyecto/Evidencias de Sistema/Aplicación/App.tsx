import { ProveedorTema, useTema } from './src/tema/TemaAplicacion';
import { useEstilosTematicos } from './src/tema/tokensTema';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Alert,
  BackHandler,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { PantallaEscanerObd } from './src/pantallas/PantallaEscanerObd';
import { ConectarEscaner } from './src/pantallas/conectarEscaner';
import { Login } from './src/pantallas/login';
import { Inicio } from './src/pantallas/inicio';
import { Registro } from './src/pantallas/registro';
import { GestionarIntegrante } from './src/pantallas/gestionarIntegrante';
import { CambiarContrasena } from './src/pantallas/cambiarContrasena';
import { HerramientasRol } from './src/pantallas/herramientasRol';
import { Cuenta } from './src/pantallas/cuenta';
import { NuevaOrdenTrabajo } from './src/pantallas/nuevaOrdenTrabajo';
import { RegistrarCliente } from './src/pantallas/registrarCliente';
import { RegistrarVehiculo } from './src/pantallas/registrarVehiculo';
import { CasosRecepcion } from './src/pantallas/casosRecepcion';
import { DetalleCasoRecepcion } from './src/pantallas/detalleCasoRecepcion';
import { CasosMecanico } from './src/pantallas/casosMecanico';
import { DetalleCasoMecanico } from './src/pantallas/detalleCasoMecanico';
import { MedicionesCaso } from './src/pantallas/medicionesCaso';
import { ChatbotCaso } from './src/pantallas/ChatbotCaso';
import type { ReferenciaHistoricoChatbot } from './src/chatbot/TiposMensajeChatbot';
import type { ConsultaCasosMecanico } from './src/casos/ServicioCasosMecanico';
import { AsignarMecanico } from './src/pantallas/asignarMecanico';
import { EliminarDatosPrueba } from './src/pantallas/eliminarDatosPrueba';
import { ClientesVehiculos } from './src/pantallas/clientesVehiculos';
import { DetalleCliente } from './src/pantallas/detalleCliente';
import {
  ProveedorProteccionSalida,
  useSolicitudSalida,
} from './src/componentes/ProteccionSalida';
import type { ClienteTaller } from './src/clientes/TiposCliente';
import type { VehiculoTaller } from './src/vehiculos/TiposVehiculo';
import type {
  CasoRecepcion,
  ConsultaCasosRecepcion,
} from './src/casos/ServicioCasosRecepcion';
import {
  crearBorradorOrdenTrabajo,
  type BorradorOrdenTrabajo,
} from './src/casos/BorradorOrdenTrabajo';
import {
  BarraNavegacionInferior,
  type DestinoBarra,
} from './src/componentes/BarraNavegacionInferior';
import {
  cerrarSesionTaller,
  iniciarSesionTaller,
  recuperarSesionTaller,
  actualizarSesionTaller,
  ErrorAccesoRevocado,
} from './src/servicios/autenticacionTaller';
import { registrarPersonalTaller } from './src/servicios/personalTaller';
import { cambiarContrasenaInicial } from './src/servicios/cambioContrasena';
import type { SesionTaller } from './src/tipos/usuarioTaller';
import {
  ProveedorEscanerObd,
  useSesionEscanerObd,
} from './src/escaner/ContextoEscanerObd';

type Ruta =
  | DestinoBarra
  | 'login'
  | 'nueva_orden'
  | 'registrar_cliente'
  | 'registrar_vehiculo'
  | 'casos_recepcion'
  | 'clientes_vehiculos'
  | 'detalle_cliente'
  | 'editar_cliente'
  | 'editar_vehiculo'
  | 'detalle_caso_recepcion'
  | 'detalle_caso_mecanico'
  | 'mediciones_caso'
  | 'chatbot_caso'
  | 'asignar_mecanico'
  | 'conectar_escaner'
  | 'pruebas_escaner'
  | 'eliminar_datos_prueba'
  | 'gestionar_integrante';

type OrigenRegistro = 'herramientas' | 'nueva_orden';
type OrigenConexion =
  | 'inicio'
  | 'herramientas'
  | 'detalle_caso_recepcion'
  | 'chatbot_caso'
  | 'mediciones_caso';
type OrigenCaso = 'casos_recepcion' | 'detalle_cliente';

// dejo las pruebas disponibles en nuestras apk internas; para distribuir la app final lo cambio a false
const PRUEBAS_INTERNAS_HABILITADAS = true;

// Punto de entrada visual. La logica BLE y OBD vive fuera de App para mantener
// este componente limitado a configurar el area segura y la barra de estado.
function ContenidoAplicacion() {
  const estilos = useEstilosTematicos(estilosBase);
  const solicitarSalida = useSolicitudSalida();
  const sesionEscaner = useSesionEscanerObd();
  const { modo, colores, cargarTemaUsuario } = useTema();
  const [ruta, establecerRuta] = useState<Ruta>('login');
  const [origenConexion, establecerOrigenConexion] =
    useState<OrigenConexion>('inicio');
  const [sesion, establecerSesion] = useState<SesionTaller | null>(null);
  const [integranteGestionId, establecerIntegranteGestionId] = useState<
    string | null
  >(null);
  const sesionActual = useRef(sesion);
  sesionActual.current = sesion;
  const [casoRecepcion, establecerCasoRecepcion] =
    useState<CasoRecepcion | null>(null);
  const [casoMecanicoId, establecerCasoMecanicoId] = useState<string | null>(
    null,
  );
  const [casoChatbot, establecerCasoChatbot] = useState<{
    casoId: string;
    vehiculo: string;
    origen: 'detalle_caso_mecanico' | 'mediciones_caso';
    historico?: ReferenciaHistoricoChatbot;
  } | null>(null);
  const [registroMedicionesInicialId, establecerRegistroMedicionesInicialId] =
    useState<string | null>(null);
  const [origenMediciones, establecerOrigenMediciones] = useState<
    'detalle_caso_mecanico' | 'chatbot_caso'
  >('detalle_caso_mecanico');
  const [consultaCasosMecanico, establecerConsultaCasosMecanico] =
    useState<ConsultaCasosMecanico>({});
  const [origenCaso, establecerOrigenCaso] =
    useState<OrigenCaso>('casos_recepcion');
  const [vehiculoConsultaId, establecerVehiculoConsultaId] = useState<
    string | null
  >(null);
  const [clienteInicialVehiculoId, establecerClienteInicialVehiculoId] =
    useState<string | null>(null);
  const [clienteConsultaId, establecerClienteConsultaId] = useState<
    string | null
  >(null);
  const [busquedaClientes, establecerBusquedaClientes] = useState('');
  const [paginaClientes, establecerPaginaClientes] = useState(0);
  const [consultaCasos, establecerConsultaCasos] =
    useState<ConsultaCasosRecepcion>({});
  const [clienteEditar, establecerClienteEditar] = useState<
    ClienteTaller | undefined
  >();
  const [vehiculoEditar, establecerVehiculoEditar] = useState<
    VehiculoTaller | undefined
  >();
  const [borradorOrden, establecerBorradorOrden] = useState(
    crearBorradorOrdenTrabajo,
  );
  const [origenRegistro, establecerOrigenRegistro] =
    useState<OrigenRegistro>('herramientas');
  const [inicializando, establecerInicializando] = useState(true);
  const [limpiezaEnCurso, establecerLimpiezaEnCurso] = useState(false);
  const [mensajeSistema, establecerMensajeSistema] = useState<string | null>(
    null,
  );
  useEffect(() => {
    let activa = true;
    async function inicializar() {
      try {
        const sesionRecuperada = await recuperarSesionTaller();
        if (activa && sesionRecuperada) {
          await cargarTemaUsuario(sesionRecuperada.usuarioId);
          if (!activa) return;
          establecerSesion(sesionRecuperada);
          establecerRuta('inicio');
        }
      } catch (capturado) {
        if (activa) {
          establecerMensajeSistema(
            capturado instanceof Error
              ? capturado.message
              : 'No se pudo recuperar la sesión.',
          );
        }
      } finally {
        if (activa) establecerInicializando(false);
      }
    }

    inicializar().catch(() => undefined);
    return () => {
      activa = false;
    };
  }, [cargarTemaUsuario]);

  useEffect(() => {
    const usuarioId = sesion?.usuarioId;
    if (!usuarioId) return;
    let activa = true;
    let comprobando = false;
    async function comprobarAcceso() {
      const anterior = sesionActual.current;
      if (
        !activa ||
        comprobando ||
        AppState.currentState !== 'active' ||
        !anterior ||
        anterior.usuarioId !== usuarioId
      )
        return;
      comprobando = true;
      try {
        const actual = await actualizarSesionTaller(anterior);
        if (!activa || sesionActual.current?.usuarioId !== usuarioId) return;
        if (
          actual.perfil !== anterior.perfil ||
          actual.tallerId !== anterior.tallerId
        ) {
          await sesionEscaner.desconectar().catch(() => undefined);
          if (!activa) return;
          establecerCasoRecepcion(null);
          establecerCasoMecanicoId(null);
          establecerCasoChatbot(null);
          establecerRegistroMedicionesInicialId(null);
          establecerBorradorOrden(crearBorradorOrdenTrabajo());
          establecerRuta('inicio');
        }
        if (
          actual.nombre !== anterior.nombre ||
          actual.perfil !== anterior.perfil ||
          actual.tallerId !== anterior.tallerId ||
          actual.debeCambiarPassword !== anterior.debeCambiarPassword
        )
          establecerSesion(actual);
      } catch (e) {
        // una caida de internet no significa que hayan desactivado la cuenta
        if (
          !(e instanceof ErrorAccesoRevocado) ||
          !activa ||
          sesionActual.current?.usuarioId !== usuarioId
        )
          return;
        establecerInicializando(true);
        establecerMensajeSistema(e.message);
        establecerSesion(null);
        establecerRuta('login');
        establecerCasoRecepcion(null);
        establecerCasoMecanicoId(null);
        establecerCasoChatbot(null);
        establecerRegistroMedicionesInicialId(null);
        establecerIntegranteGestionId(null);
        establecerClienteConsultaId(null);
        establecerVehiculoConsultaId(null);
        establecerClienteEditar(undefined);
        establecerVehiculoEditar(undefined);
        establecerBorradorOrden(crearBorradorOrdenTrabajo());
        try {
          await sesionEscaner.desconectar().catch(() => undefined);
          await cerrarSesionTaller(true).catch(() => undefined);
          await cargarTemaUsuario(null).catch(() => undefined);
        } finally {
          establecerInicializando(false);
        }
      } finally {
        comprobando = false;
      }
    }
    const intervalo = setInterval(() => {
      comprobarAcceso().catch(() => undefined);
    }, 30000);
    const observador = AppState.addEventListener('change', estado => {
      if (estado === 'active') comprobarAcceso().catch(() => undefined);
    });
    return () => {
      activa = false;
      clearInterval(intervalo);
      observador.remove();
    };
    // conservo la ultima sesion en la referencia para no reiniciar el intervalo al editar el nombre
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesion?.usuarioId]);

  async function ingresar(correo: string, contrasena: string) {
    const siguienteSesion = await iniciarSesionTaller(correo, contrasena);
    await cargarTemaUsuario(siguienteSesion.usuarioId);
    establecerSesion(siguienteSesion);
    establecerMensajeSistema(null);
    establecerRuta('inicio');
  }

  async function cerrarSesion() {
    // al salir cierro tambien el enlace con el auto para no dejar una sesion ajena activa
    await sesionEscaner.desconectar().catch(() => undefined);
    await cerrarSesionTaller();
    await cargarTemaUsuario(null);
    establecerSesion(null);
    establecerIntegranteGestionId(null);
    establecerCasoRecepcion(null);
    establecerCasoMecanicoId(null);
    establecerCasoChatbot(null);
    establecerRegistroMedicionesInicialId(null);
    establecerOrigenMediciones('detalle_caso_mecanico');
    establecerConsultaCasosMecanico({});
    establecerClienteInicialVehiculoId(null);
    establecerBorradorOrden(crearBorradorOrdenTrabajo());
    establecerOrigenRegistro('herramientas');
    establecerRuta('login');
    establecerClienteConsultaId(null);
    establecerVehiculoConsultaId(null);
    establecerOrigenCaso('casos_recepcion');
    establecerBusquedaClientes('');
    establecerPaginaClientes(0);
    establecerConsultaCasos({});
  }

  async function completarCambio(contrasena: string) {
    const siguienteSesion = await cambiarContrasenaInicial(contrasena);
    await cargarTemaUsuario(siguienteSesion.usuarioId);
    establecerSesion(siguienteSesion);
    establecerMensajeSistema(null);
    establecerRuta('inicio');
    return siguienteSesion;
  }

  function navegar(destino: DestinoBarra) {
    if (limpiezaEnCurso) return;
    if (!sesion || sesion.debeCambiarPassword) return;
    if (destino === 'registro' && sesion.perfil !== 'administrador') return;
    if (destino === 'herramientas' && sesion.perfil === 'administrador') return;
    solicitarSalida(() => {
      const continuar = () => {
        establecerCasoRecepcion(null);
        establecerCasoMecanicoId(null);
        establecerClienteInicialVehiculoId(null);
        establecerBorradorOrden(crearBorradorOrdenTrabajo());
        establecerOrigenRegistro('herramientas');
        establecerRuta(destino);
        establecerClienteConsultaId(null);
        establecerVehiculoConsultaId(null);
        establecerOrigenCaso('casos_recepcion');
        establecerClienteEditar(undefined);
        establecerVehiculoEditar(undefined);
      };
      if (
        origenRegistro === 'nueva_orden' &&
        (ruta === 'registrar_cliente' || ruta === 'registrar_vehiculo') &&
        (borradorOrden.motivoIngreso ||
          borradorOrden.clienteId ||
          borradorOrden.busquedaCliente)
      ) {
        Alert.alert(
          'Salir de la orden',
          'Se perderá el borrador de la orden de trabajo. Los registros ya guardados se conservarán.',
          [
            { text: 'Continuar aquí', style: 'cancel' },
            { text: 'Salir', style: 'destructive', onPress: continuar },
          ],
          { cancelable: false },
        );
      } else continuar();
    });
  }

  function abrirCaso(
    caso: CasoRecepcion,
    origen: OrigenCaso = 'casos_recepcion',
  ) {
    if (sesion?.perfil !== 'recepcion' || sesion.debeCambiarPassword) return;
    establecerOrigenCaso(origen);
    establecerCasoRecepcion(caso);
    establecerRuta('detalle_caso_recepcion');
  }

  function abrirConexion(origen: OrigenConexion) {
    if (
      !sesion ||
      sesion.perfil === 'administrador' ||
      sesion.debeCambiarPassword
    )
      return;
    establecerOrigenConexion(origen);
    establecerRuta('conectar_escaner');
  }

  function volverDeConexion() {
    establecerRuta(origenConexion);
  }

  function volverDelChat() {
    if (casoChatbot?.origen === 'mediciones_caso')
      establecerOrigenMediciones('detalle_caso_mecanico');
    establecerRuta(casoChatbot?.origen ?? 'herramientas');
    establecerCasoChatbot(null);
  }

  function actualizarBorrador(cambios: Partial<BorradorOrdenTrabajo>) {
    establecerBorradorOrden(actual => ({ ...actual, ...cambios }));
  }

  function volverDelRegistro() {
    if (ruta === 'editar_cliente' || ruta === 'editar_vehiculo') {
      establecerClienteEditar(undefined);
      establecerVehiculoEditar(undefined);
      establecerRuta('detalle_cliente');
      return;
    }
    establecerClienteInicialVehiculoId(null);
    establecerRuta(
      origenRegistro === 'nueva_orden' ? 'nueva_orden' : 'herramientas',
    );
    establecerOrigenRegistro('herramientas');
  }

  useEffect(() => {
    const suscripcion = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (!sesion || inicializando || ruta === 'conectar_escaner')
          return false;
        if (limpiezaEnCurso || sesion.debeCambiarPassword) return true;
        solicitarSalida(() => {
          if (
            ruta === 'registrar_cliente' ||
            ruta === 'registrar_vehiculo' ||
            ruta === 'editar_cliente' ||
            ruta === 'editar_vehiculo'
          )
            volverDelRegistro();
          else if (ruta === 'asignar_mecanico')
            establecerRuta('detalle_caso_recepcion');
          else if (ruta === 'detalle_caso_recepcion') {
            establecerCasoRecepcion(null);
            establecerRuta(
              origenCaso === 'detalle_cliente' && clienteConsultaId
                ? 'detalle_cliente'
                : 'casos_recepcion',
            );
          } else if (ruta === 'chatbot_caso') {
            volverDelChat();
          } else if (ruta === 'mediciones_caso') {
            establecerRuta(origenMediciones);
          } else if (ruta === 'detalle_caso_mecanico') {
            establecerCasoMecanicoId(null);
            establecerRuta('herramientas');
          } else if (ruta === 'detalle_cliente')
            establecerRuta('clientes_vehiculos');
          else if (ruta === 'pruebas_escaner') establecerRuta('cuenta');
          else if (
            ruta === 'nueva_orden' ||
            ruta === 'casos_recepcion' ||
            ruta === 'clientes_vehiculos' ||
            ruta === 'eliminar_datos_prueba'
          ) {
            establecerBorradorOrden(crearBorradorOrdenTrabajo());
            establecerRuta('herramientas');
          } else if (ruta === 'inicio') BackHandler.exitApp();
          else establecerRuta('inicio');
        });
        return true;
      },
    );
    return () => suscripcion.remove();
  });

  const mostrarBarra =
    !inicializando &&
    Boolean(sesion) &&
    !sesion?.debeCambiarPassword &&
    !limpiezaEnCurso &&
    ruta !== 'conectar_escaner';
  const destinoActivo: DestinoBarra =
    ruta === 'gestionar_integrante'
      ? 'inicio'
      : ruta === 'nueva_orden' ||
        ruta === 'registrar_cliente' ||
        ruta === 'registrar_vehiculo' ||
        ruta === 'casos_recepcion' ||
        ruta === 'clientes_vehiculos' ||
        ruta === 'detalle_cliente' ||
        ruta === 'editar_cliente' ||
        ruta === 'editar_vehiculo' ||
        ruta === 'detalle_caso_recepcion' ||
        ruta === 'detalle_caso_mecanico' ||
        ruta === 'mediciones_caso' ||
        ruta === 'chatbot_caso' ||
        ruta === 'asignar_mecanico' ||
        ruta === 'eliminar_datos_prueba'
      ? 'herramientas'
      : ruta === 'pruebas_escaner'
      ? 'cuenta'
      : ruta === 'conectar_escaner'
      ? 'herramientas'
      : ruta === 'login'
      ? 'inicio'
      : ruta;

  return (
    <>
      <StatusBar
        barStyle={modo === 'oscuro' ? 'light-content' : 'dark-content'}
        backgroundColor={colores.fondo}
      />
      <SafeAreaView
        style={estilos.contenedor}
        edges={['top', 'right', 'bottom', 'left']}
      >
        {inicializando && (
          <View style={estilos.cargando}>
            <ActivityIndicator color={colores.primario} size="large" />
            <Text style={estilos.textoCargando}>Recuperando sesión...</Text>
          </View>
        )}
        {!inicializando && !sesion && (
          <Login alIngresar={ingresar} mensajeSistema={mensajeSistema} />
        )}
        {!inicializando && sesion?.debeCambiarPassword && (
          <CambiarContrasena
            alCambiar={completarCambio}
            alCerrarSesion={cerrarSesion}
          />
        )}
        {!inicializando &&
          !sesion?.debeCambiarPassword &&
          ruta === 'inicio' &&
          sesion && (
            <Inicio
              sesion={sesion}
              alAbrirEscaner={() => {
                if (sesion.perfil === 'administrador') {
                  establecerRuta('pruebas_escaner');
                  return;
                }
                abrirConexion('inicio');
              }}
              alAbrirRegistro={() => establecerRuta('registro')}
              alGestionarIntegrante={id => {
                establecerIntegranteGestionId(id);
                establecerRuta('gestionar_integrante');
              }}
              alAbrirCuenta={() => establecerRuta('cuenta')}
              alAbrirNuevaOrden={() => {
                establecerBorradorOrden(crearBorradorOrdenTrabajo());
                establecerOrigenRegistro('herramientas');
                establecerRuta('nueva_orden');
              }}
              alAbrirCasosRecepcion={() => establecerRuta('casos_recepcion')}
              alAbrirCasosMecanico={() => establecerRuta('herramientas')}
              alAbrirCasoMecanico={casoId => {
                establecerCasoMecanicoId(casoId);
                establecerRuta('detalle_caso_mecanico');
              }}
            />
          )}
        {!inicializando &&
          ruta === 'herramientas' &&
          sesion &&
          !sesion.debeCambiarPassword &&
          sesion.perfil === 'recepcion' && (
            <HerramientasRol
              sesion={sesion}
              alAbrirEscaner={() => abrirConexion('herramientas')}
              alAbrirNuevaOrden={() => {
                establecerBorradorOrden(crearBorradorOrdenTrabajo());
                establecerOrigenRegistro('herramientas');
                establecerRuta('nueva_orden');
              }}
              alAbrirRegistroCliente={() => {
                establecerOrigenRegistro('herramientas');
                establecerRuta('registrar_cliente');
              }}
              alAbrirRegistroVehiculo={() => {
                establecerClienteInicialVehiculoId(null);
                establecerOrigenRegistro('herramientas');
                establecerRuta('registrar_vehiculo');
              }}
              alAbrirCasosRecepcion={() => establecerRuta('casos_recepcion')}
              alAbrirClientesVehiculos={() => {
                if (sesion.perfil !== 'recepcion') return;
                establecerClienteConsultaId(null);
                establecerVehiculoConsultaId(null);
                establecerBusquedaClientes('');
                establecerPaginaClientes(0);
                establecerRuta('clientes_vehiculos');
              }}
              alAbrirLimpieza={() => {
                establecerCasoRecepcion(null);
                establecerBorradorOrden(crearBorradorOrdenTrabajo());
                establecerRuta('eliminar_datos_prueba');
              }}
            />
          )}
        {!inicializando &&
          ruta === 'herramientas' &&
          sesion?.perfil === 'mecanico' &&
          !sesion.debeCambiarPassword && (
            <CasosMecanico
              key={sesion.usuarioId}
              sesion={sesion}
              consultaInicial={consultaCasosMecanico}
              alCambiarConsulta={establecerConsultaCasosMecanico}
              alAbrirCaso={casoId => {
                establecerCasoMecanicoId(casoId);
                establecerRuta('detalle_caso_mecanico');
              }}
            />
          )}
        {!inicializando &&
          ruta === 'detalle_caso_mecanico' &&
          sesion?.perfil === 'mecanico' &&
          !sesion.debeCambiarPassword &&
          casoMecanicoId && (
            <DetalleCasoMecanico
              key={`${sesion.usuarioId}:${casoMecanicoId}`}
              casoId={casoMecanicoId}
              sesion={sesion}
              alAbrirMediciones={() => {
                establecerOrigenMediciones('detalle_caso_mecanico');
                establecerRegistroMedicionesInicialId(null);
                establecerRuta('mediciones_caso');
              }}
              alAbrirAsistente={vehiculo => {
                establecerCasoChatbot({
                  casoId: casoMecanicoId,
                  vehiculo,
                  origen: 'detalle_caso_mecanico',
                });
                establecerRuta('chatbot_caso');
              }}
              alVolver={() => {
                establecerCasoMecanicoId(null);
                establecerRuta('herramientas');
              }}
            />
          )}
        {!inicializando &&
          (ruta === 'chatbot_caso' ||
            (ruta === 'conectar_escaner' &&
              origenConexion === 'chatbot_caso') ||
            (origenMediciones === 'chatbot_caso' &&
              (ruta === 'mediciones_caso' ||
                (ruta === 'conectar_escaner' &&
                  origenConexion === 'mediciones_caso')))) &&
          casoChatbot &&
          sesion &&
          !sesion.debeCambiarPassword &&
          sesion.perfil === 'mecanico' && (
            <ChatbotCaso
              key={`${sesion.tallerId}:${sesion.usuarioId}:${sesion.perfil}:${casoChatbot.casoId}`}
              casoId={casoChatbot.casoId}
              vehiculo={casoChatbot.vehiculo}
              sesion={sesion}
              visible={ruta === 'chatbot_caso'}
              alConectar={() => abrirConexion('chatbot_caso')}
              historicoInicial={casoChatbot.historico}
              alAbrirHistorico={referencia => {
                establecerOrigenMediciones('chatbot_caso');
                establecerRegistroMedicionesInicialId(referencia.id);
                establecerRuta('mediciones_caso');
              }}
              alVolver={volverDelChat}
            />
          )}
        {!inicializando &&
          (ruta === 'mediciones_caso' ||
            (ruta === 'chatbot_caso' &&
              casoChatbot?.origen === 'mediciones_caso') ||
            (ruta === 'conectar_escaner' &&
              origenConexion === 'mediciones_caso')) &&
          sesion?.perfil === 'mecanico' &&
          !sesion.debeCambiarPassword &&
          casoMecanicoId && (
            <MedicionesCaso
              key={`${sesion.usuarioId}:${casoMecanicoId}`}
              casoId={casoMecanicoId}
              sesion={sesion}
              visible={ruta === 'mediciones_caso'}
              registroInicialId={registroMedicionesInicialId}
              alVolver={() => establecerRuta(origenMediciones)}
              alAnalizarRegistro={(referencia, vehiculo) => {
                establecerCasoChatbot({
                  casoId: casoMecanicoId,
                  vehiculo,
                  origen: 'mediciones_caso',
                  historico: referencia,
                });
                establecerRuta('chatbot_caso');
              }}
              alConectar={() => abrirConexion('mediciones_caso')}
            />
          )}
        {!inicializando &&
          ruta === 'clientes_vehiculos' &&
          sesion?.perfil === 'recepcion' &&
          !sesion.debeCambiarPassword && (
            <ClientesVehiculos
              busqueda={busquedaClientes}
              pagina={paginaClientes}
              alCambiarBusqueda={texto => {
                establecerBusquedaClientes(texto);
                establecerPaginaClientes(0);
              }}
              alCambiarPagina={establecerPaginaClientes}
              alAbrirCliente={clienteId => {
                establecerClienteConsultaId(clienteId);
                establecerVehiculoConsultaId(null);
                establecerRuta('detalle_cliente');
              }}
              alVolver={() => establecerRuta('herramientas')}
            />
          )}
        {!inicializando &&
          ruta === 'detalle_cliente' &&
          sesion?.perfil === 'recepcion' &&
          !sesion.debeCambiarPassword &&
          clienteConsultaId && (
            <DetalleCliente
              key={clienteConsultaId}
              clienteId={clienteConsultaId}
              vehiculoAbiertoId={vehiculoConsultaId}
              alCambiarVehiculoAbierto={establecerVehiculoConsultaId}
              alAbrirCaso={caso => abrirCaso(caso, 'detalle_cliente')}
              alEditarCliente={cliente => {
                establecerClienteEditar(cliente);
                establecerRuta('editar_cliente');
              }}
              alEditarVehiculo={vehiculo => {
                establecerVehiculoEditar(vehiculo);
                establecerRuta('editar_vehiculo');
              }}
              alVolver={() => {
                establecerClienteConsultaId(null);
                establecerVehiculoConsultaId(null);
                establecerRuta('clientes_vehiculos');
              }}
            />
          )}
        {!inicializando &&
          ruta === 'nueva_orden' &&
          sesion?.perfil === 'recepcion' &&
          !sesion.debeCambiarPassword && (
            <NuevaOrdenTrabajo
              sesion={sesion}
              borrador={borradorOrden}
              alActualizarBorrador={actualizarBorrador}
              alRegistrarCliente={() => {
                establecerOrigenRegistro('nueva_orden');
                establecerRuta('registrar_cliente');
              }}
              alRegistrarVehiculo={clienteId => {
                establecerClienteInicialVehiculoId(clienteId);
                establecerOrigenRegistro('nueva_orden');
                establecerRuta('registrar_vehiculo');
              }}
              alVolver={() => {
                establecerBorradorOrden(crearBorradorOrdenTrabajo());
                establecerRuta('herramientas');
              }}
              alCasoCreado={caso => {
                establecerBorradorOrden(crearBorradorOrdenTrabajo());
                abrirCaso(caso);
              }}
            />
          )}
        {!inicializando &&
          (ruta === 'registrar_cliente' || ruta === 'editar_cliente') &&
          sesion?.perfil === 'recepcion' &&
          !sesion.debeCambiarPassword && (
            <RegistrarCliente
              key={ruta}
              clienteEditar={
                ruta === 'editar_cliente' ? clienteEditar : undefined
              }
              alGuardarEdicion={volverDelRegistro}
              sesion={sesion}
              etiquetaFinalizar={
                origenRegistro === 'nueva_orden'
                  ? 'Volver a la orden'
                  : 'Finalizar'
              }
              alClienteRegistrado={cliente => {
                if (origenRegistro !== 'nueva_orden') return;
                actualizarBorrador({
                  busquedaCliente: cliente.nombre,
                  clienteId: cliente.id,
                  vehiculoId: null,
                });
              }}
              alAgregarVehiculo={clienteId => {
                establecerClienteInicialVehiculoId(clienteId);
                establecerRuta('registrar_vehiculo');
              }}
              alFinalizar={volverDelRegistro}
              alVolver={volverDelRegistro}
            />
          )}
        {!inicializando &&
          (ruta === 'registrar_vehiculo' || ruta === 'editar_vehiculo') &&
          sesion?.perfil === 'recepcion' &&
          !sesion.debeCambiarPassword && (
            <RegistrarVehiculo
              key={ruta}
              vehiculoEditar={
                ruta === 'editar_vehiculo' ? vehiculoEditar : undefined
              }
              alGuardarEdicion={volverDelRegistro}
              sesion={sesion}
              clienteInicialId={
                ruta === 'editar_vehiculo'
                  ? vehiculoEditar?.clienteId
                  : clienteInicialVehiculoId
              }
              etiquetaFinalizar={
                origenRegistro === 'nueva_orden'
                  ? 'Volver a la orden'
                  : 'Finalizar'
              }
              alVehiculoRegistrado={vehiculo => {
                if (origenRegistro !== 'nueva_orden') return;
                actualizarBorrador({
                  clienteId: vehiculo.clienteId,
                  vehiculoId: vehiculo.id,
                });
              }}
              alFinalizar={volverDelRegistro}
              alVolver={volverDelRegistro}
            />
          )}
        {!inicializando &&
          ruta === 'casos_recepcion' &&
          sesion?.perfil === 'recepcion' &&
          !sesion.debeCambiarPassword && (
            <CasosRecepcion
              consultaInicial={consultaCasos}
              alCambiarConsulta={establecerConsultaCasos}
              alAbrirCaso={caso => {
                abrirCaso(caso);
              }}
              alVolver={() => establecerRuta('herramientas')}
            />
          )}
        {!inicializando &&
          ruta === 'detalle_caso_recepcion' &&
          sesion?.perfil === 'recepcion' &&
          !sesion.debeCambiarPassword &&
          casoRecepcion && (
            <DetalleCasoRecepcion
              caso={casoRecepcion}
              sesion={sesion}
              alAbrirEscaner={() => abrirConexion('detalle_caso_recepcion')}
              alActualizarCaso={establecerCasoRecepcion}
              alAsignarMecanico={() => establecerRuta('asignar_mecanico')}
              alVolver={() => {
                establecerCasoRecepcion(null);
                // regreso a la ficha desde la que abri el caso, sin cerrar su auto
                establecerRuta(
                  origenCaso === 'detalle_cliente' && clienteConsultaId
                    ? 'detalle_cliente'
                    : 'casos_recepcion',
                );
              }}
            />
          )}
        {!inicializando &&
          ruta === 'asignar_mecanico' &&
          sesion?.perfil === 'recepcion' &&
          !sesion.debeCambiarPassword &&
          casoRecepcion && (
            <AsignarMecanico
              key={casoRecepcion.id}
              caso={casoRecepcion}
              sesion={sesion}
              alVolver={() => establecerRuta('detalle_caso_recepcion')}
              alCompletar={caso => {
                establecerCasoRecepcion(caso);
                establecerRuta('detalle_caso_recepcion');
              }}
            />
          )}
        {!inicializando &&
          ruta === 'eliminar_datos_prueba' &&
          sesion?.perfil === 'recepcion' &&
          !sesion.debeCambiarPassword && (
            <EliminarDatosPrueba
              sesion={sesion}
              alVolver={() => establecerRuta('herramientas')}
              alCambiarOperacion={establecerLimpiezaEnCurso}
              alEliminar={() => {
                establecerCasoRecepcion(null);
                establecerClienteInicialVehiculoId(null);
                establecerBorradorOrden(crearBorradorOrdenTrabajo());
              }}
            />
          )}
        {!inicializando &&
          ruta === 'gestionar_integrante' &&
          sesion?.perfil === 'administrador' &&
          !sesion.debeCambiarPassword &&
          integranteGestionId && (
            <GestionarIntegrante
              usuarioId={integranteGestionId}
              alVolver={() => establecerRuta('inicio')}
            />
          )}
        {!inicializando &&
          ruta === 'registro' &&
          !sesion?.debeCambiarPassword &&
          sesion?.perfil === 'administrador' && (
            <Registro
              alRegistrar={registrarPersonalTaller}
              alVolver={() => establecerRuta('inicio')}
            />
          )}
        {!inicializando &&
          ruta === 'conectar_escaner' &&
          sesion &&
          sesion.perfil !== 'administrador' &&
          !sesion.debeCambiarPassword && (
            <ConectarEscaner
              alVolver={volverDeConexion}
              alPreparado={volverDeConexion}
            />
          )}
        {!inicializando &&
          ruta === 'pruebas_escaner' &&
          PRUEBAS_INTERNAS_HABILITADAS &&
          sesion &&
          !sesion.debeCambiarPassword && (
            <PantallaEscanerObd alVolver={() => establecerRuta('cuenta')} />
          )}
        {!inicializando &&
          ruta === 'cuenta' &&
          sesion &&
          !sesion.debeCambiarPassword && (
            <Cuenta
              sesion={sesion}
              alCerrarSesion={cerrarSesion}
              alAbrirPruebas={
                PRUEBAS_INTERNAS_HABILITADAS
                  ? () => establecerRuta('pruebas_escaner')
                  : undefined
              }
            />
          )}
        {mostrarBarra && sesion ? (
          <BarraNavegacionInferior
            perfil={sesion.perfil}
            destinoActivo={destinoActivo}
            alNavegar={navegar}
          />
        ) : null}
      </SafeAreaView>
    </>
  );
}

// mantengo una sola sesion del escaner mientras el trabajador recorre la app
function Aplicacion() {
  return (
    <ProveedorTema>
      <SafeAreaProvider>
        <ProveedorEscanerObd>
          <ProveedorProteccionSalida>
            <ContenidoAplicacion />
          </ProveedorProteccionSalida>
        </ProveedorEscanerObd>
      </SafeAreaProvider>
    </ProveedorTema>
  );
}

const estilosBase = StyleSheet.create({
  contenedor: { flex: 1, backgroundColor: '#0D0D0E' },
  cargando: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  textoCargando: { color: '#A1A1AA', fontSize: 13 },
});

export default Aplicacion;
