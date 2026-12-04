import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useConversacionCaso } from '../chatbot/useConversacionCaso';
import { useLecturaActualChatbot } from '../chatbot/usarLecturaActualChatbot';
import { useConsultaVoz } from '../chatbot/usarConsultaVoz';
import { ContenidoMensajeChatbot } from '../chatbot/ContenidoMensajeChatbot';
import type {
  MensajeChatbot,
  ReferenciaHistoricoChatbot,
} from '../chatbot/TiposMensajeChatbot';
import { leerReferenciaHistorico } from '../../supabase/functions/_shared/PrepararAnalisisHistorico';
import { useProteccionSalida } from '../componentes/ProteccionSalida';
import { useColoresTema, useEstilosTematicos } from '../tema/tokensTema';
import type { SesionTaller } from '../tipos/usuarioTaller';

interface Propiedades {
  casoId: string;
  vehiculo: string;
  sesion: SesionTaller;
  alVolver: () => void;
  historicoInicial?: ReferenciaHistoricoChatbot | null;
  alAbrirHistorico?: (referencia: ReferenciaHistoricoChatbot) => void;
  visible?: boolean;
  alConectar?: () => void;
}

export function ChatbotCaso({
  casoId,
  vehiculo,
  sesion,
  alVolver,
  historicoInicial = null,
  alAbrirHistorico,
  visible = true,
  alConectar,
}: Propiedades) {
  const estilos = useEstilosTematicos(estilosBase);
  const colores = useColoresTema();
  const lecturas = useLecturaActualChatbot(casoId, sesion, visible);
  const chat = useConversacionCaso(casoId, sesion, historicoInicial, {
    disponibilidad: lecturas.disponibilidad(),
    ejecutar: lecturas.ejecutar,
  });
  const acceso = chat.permiso?.puedeVer;
  const puedeEscribir = acceso && chat.permiso?.puedeEscribir;
  const lista = useRef<FlatList<MensajeChatbot>>(null);
  const seguirFinal = useRef(true);
  const bloqueoVoz =
    chat.cargando ||
    chat.enviando ||
    !!chat.pendiente ||
    chat.cargandoAnteriores ||
    lecturas.preparando ||
    !!chat.borrador.trim();
  const voz = useConsultaVoz({
    casoId,
    sesion,
    visible,
    habilitado: !!puedeEscribir && chat.historialDisponible,
    bloqueado: bloqueoVoz,
    alEnviar: texto => {
      seguirFinal.current = true;
      return chat.enviarTexto(texto);
    },
  });
  const puedeGrabar =
    !!puedeEscribir &&
    chat.historialDisponible &&
    !bloqueoVoz &&
    !voz.activo &&
    visible;
  const accionVoz = useRef({ voz, puedeGrabar });
  accionVoz.current = { voz, puedeGrabar };
  const escalaMicrofono = useRef(new Animated.Value(1)).current;
  const avanceDescarte = useRef(new Animated.Value(0)).current;
  const pulsoMicrofono = useRef(new Animated.Value(0)).current;
  const avisoDescarte = useRef(new Animated.Value(0)).current;
  const [audioDescartado, establecerAudioDescartado] = useState(false);
  const gestoActivo = useRef(false);
  const sosteniendo = ['preparando', 'grabando', 'listo'].includes(voz.estado);

  function restablecerGesto() {
    gestoActivo.current = false;
    avanceDescarte.setValue(0);
    Animated.spring(escalaMicrofono, {
      toValue: 1,
      speed: 24,
      bounciness: 0,
      useNativeDriver: true,
    }).start();
  }

  function mostrarDescarte() {
    restablecerGesto();
    establecerAudioDescartado(true);
  }

  const gestoVoz = useRef<ReturnType<typeof PanResponder.create> | null>(null);
  if (!gestoVoz.current)
    gestoVoz.current = PanResponder.create({
      onStartShouldSetPanResponder: evento =>
        accionVoz.current.puedeGrabar &&
        evento.nativeEvent.touches.length === 1,
      onPanResponderGrant: () => {
        gestoActivo.current = true;
        establecerAudioDescartado(false);
        avanceDescarte.setValue(0);
        Animated.spring(escalaMicrofono, {
          toValue: 1.18,
          speed: 28,
          bounciness: 5,
          useNativeDriver: true,
        }).start();
        accionVoz.current.voz.iniciar().catch(() => undefined);
      },
      onPanResponderStart: evento => {
        if (evento.nativeEvent.touches.length > 1) {
          restablecerGesto();
          accionVoz.current.voz.descartar();
        }
      },
      onPanResponderMove: (_, gesto) => {
        if (gesto.numberActiveTouches > 1) {
          restablecerGesto();
          accionVoz.current.voz.descartar();
        } else {
          // muevo solo la animacion; no reconstruyo el chat por cada desplazamiento
          if (gestoActivo.current)
            avanceDescarte.setValue(Math.min(1, Math.max(0, -gesto.dx / 70)));
          if (accionVoz.current.voz.desplazar(gesto.dx)) mostrarDescarte();
        }
      },
      onPanResponderRelease: () => {
        restablecerGesto();
        accionVoz.current.voz.soltar().catch(() => undefined);
      },
      onPanResponderTerminate: () => {
        restablecerGesto();
        accionVoz.current.voz.descartar();
      },
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
    });

  useEffect(() => {
    if (!sosteniendo || !visible) {
      gestoActivo.current = false;
      avanceDescarte.setValue(0);
      escalaMicrofono.setValue(1);
      return;
    }
    const pulso = Animated.loop(
      Animated.sequence([
        Animated.timing(pulsoMicrofono, {
          toValue: 1,
          duration: 700,
          useNativeDriver: true,
          isInteraction: false,
        }),
        Animated.timing(pulsoMicrofono, {
          toValue: 0,
          duration: 700,
          useNativeDriver: true,
          isInteraction: false,
        }),
      ]),
    );
    pulso.start();
    return () => {
      pulso.stop();
      pulsoMicrofono.setValue(0);
    };
  }, [sosteniendo, visible, avanceDescarte, escalaMicrofono, pulsoMicrofono]);

  useEffect(() => {
    if (!audioDescartado) return;
    avisoDescarte.setValue(0);
    const animacion = Animated.sequence([
      Animated.timing(avisoDescarte, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.delay(1100),
      Animated.timing(avisoDescarte, {
        toValue: 0,
        duration: 220,
        useNativeDriver: true,
      }),
    ]);
    animacion.start(({ finished }) => {
      if (finished) establecerAudioDescartado(false);
    });
    return () => animacion.stop();
  }, [audioDescartado, avisoDescarte]);

  useEffect(() => {
    establecerAudioDescartado(false);
    return () => {
      escalaMicrofono.stopAnimation();
      avanceDescarte.stopAnimation();
    };
  }, [
    casoId,
    sesion.usuarioId,
    sesion.tallerId,
    visible,
    escalaMicrofono,
    avanceDescarte,
  ]);
  const ultimoMensaje = chat.mensajes[chat.mensajes.length - 1]?.id;
  const montada = useRef(true);
  const solicitarSalida = useProteccionSalida({
    activa: visible,
    ocupado: chat.enviando || voz.ocupado,
    cambios: (!!chat.borrador.trim() && !chat.pendiente) || voz.activo,
    cancelar: !chat.enviando && voz.ocupado ? () => voz.descartar() : undefined,
    etiquetaCancelar: 'Descartar audio',
    mensajeOcupado: voz.ocupado
      ? 'Puedes descartar el audio para salir del chat.'
      : 'La respuesta está en preparación. Espera a que termine; si cierras la app, el envío queda pendiente de confirmar.',
    mensajeCambios:
      'El mensaje o audio que aún no enviaste no quedará guardado.',
  });

  useEffect(() => {
    if (seguirFinal.current && ultimoMensaje)
      lista.current?.scrollToEnd({ animated: false });
  }, [ultimoMensaje]);
  useEffect(() => {
    montada.current = true;
    return () => {
      montada.current = false;
    };
  }, []);

  function descartar() {
    Alert.alert(
      'Descartar envío pendiente',
      'Solo se retirará el pendiente de este teléfono. El historial no se borra. Si envías de nuevo, será otra consulta y puede generar consumo.',
      [
        { text: 'Volver', style: 'cancel' },
        {
          text: 'Descartar',
          style: 'destructive',
          onPress: () => {
            if (montada.current)
              chat.descartarPendiente().catch(() => undefined);
          },
        },
      ],
      { cancelable: false },
    );
  }

  const puedeEnviar =
    puedeEscribir &&
    chat.historialDisponible &&
    !chat.cargando &&
    !chat.enviando &&
    !lecturas.preparando &&
    !chat.cargandoAnteriores &&
    !chat.pendiente &&
    !voz.activo &&
    !!chat.borrador.trim();

  if (!visible) return null;

  return (
    <KeyboardAvoidingView
      style={estilos.pantalla}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <View style={estilos.cabecera}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Volver al caso"
          style={estilos.volver}
          onPress={() => solicitarSalida(alVolver)}
        >
          <Text style={estilos.flecha}>‹</Text>
        </Pressable>
        <View style={estilos.identificacion}>
          <Text style={estilos.titulo}>Asistente</Text>
          <Text numberOfLines={2} style={estilos.subtitulo}>
            {vehiculo} · Caso {casoId.slice(0, 8)}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Actualizar conversación"
          disabled={chat.cargando || chat.enviando || voz.activo}
          onPress={() => chat.recargar()}
        >
          {chat.cargando ? (
            <ActivityIndicator size="small" color={colores.primario} />
          ) : (
            <Text style={estilos.enlace}>Actualizar</Text>
          )}
        </Pressable>
      </View>
      <FlatList
        ref={lista}
        data={acceso ? chat.mensajes : []}
        keyExtractor={m => m.id}
        contentContainerStyle={estilos.historial}
        keyboardShouldPersistTaps="handled"
        maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
        onScroll={evento => {
          const { layoutMeasurement, contentOffset, contentSize } =
            evento.nativeEvent;
          seguirFinal.current =
            contentSize.height - layoutMeasurement.height - contentOffset.y <
            100;
        }}
        scrollEventThrottle={100}
        onContentSizeChange={() => {
          if (seguirFinal.current && !chat.cargandoAnteriores)
            lista.current?.scrollToEnd({ animated: false });
        }}
        ListHeaderComponent={
          acceso && chat.hayAnteriores ? (
            <Pressable
              accessibilityRole="button"
              disabled={
                chat.cargandoAnteriores || chat.cargando || chat.enviando
              }
              style={estilos.anteriores}
              onPress={() => {
                seguirFinal.current = false;
                chat.cargarAnteriores().catch(() => undefined);
              }}
            >
              {chat.cargandoAnteriores ? (
                <ActivityIndicator color={colores.primario} />
              ) : (
                <Text style={estilos.enlace}>Ver mensajes anteriores</Text>
              )}
            </Pressable>
          ) : null
        }
        ListEmptyComponent={
          !chat.cargando && acceso && chat.historialDisponible ? (
            <Text style={estilos.vacio}>
              Todavía no hay mensajes en este caso.
            </Text>
          ) : null
        }
        renderItem={({ item }) => {
          const esTrabajador = item.tipoAutor === 'usuario';
          const rol = item.rolAutor === 'mecanico' ? 'Mecánico' : 'Recepción';
          const nombre =
            item.autorNombre ||
            (item.autorId === sesion.usuarioId ? sesion.nombre : null);
          const autor = esTrabajador
            ? nombre
              ? `${nombre} · ${rol}`
              : rol
            : item.tipoAutor === 'asistente'
            ? 'Asistente'
            : 'Sistema';
          const fecha = new Date(item.creadoEn);
          const uso = item.metadatos.uso as { truncada?: boolean } | undefined;
          const referencia = leerReferenciaHistorico(item.metadatos.historico);
          const lectura = item.metadatos.lecturaActual as
            | { estado?: string; obtenidoEn?: string }
            | undefined;
          return (
            <View
              style={[
                estilos.mensaje,
                esTrabajador
                  ? estilos.mensajeTrabajador
                  : estilos.mensajeAsistente,
              ]}
            >
              <Text style={estilos.autor}>{autor}</Text>
              {referencia ? (
                <View style={estilos.referencia}>
                  <Text style={estilos.secundario}>
                    Histórico: {referencia.titulo ?? 'Registro de mediciones'} ·{' '}
                    {new Date(referencia.inicio).toLocaleString('es-CL')}
                  </Text>
                  {sesion.perfil === 'mecanico' && alAbrirHistorico ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Ver gráfico del histórico"
                      disabled={chat.enviando}
                      onPress={() =>
                        solicitarSalida(() => alAbrirHistorico(referencia))
                      }
                    >
                      <Text style={estilos.enlace}>Ver gráfico</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
              {item.tipoAutor === 'asistente' ? (
                <ContenidoMensajeChatbot
                  contenido={item.contenido}
                  estiloTexto={estilos.textoMensaje}
                />
              ) : (
                <Text selectable style={estilos.textoMensaje}>
                  {item.contenido}
                </Text>
              )}
              {uso?.truncada ? (
                <Text style={estilos.avisoLongitud}>
                  Respuesta limitada por longitud.
                </Text>
              ) : null}
              {lectura?.estado === 'correcto' && lectura.obtenidoEn ? (
                <Text style={estilos.secundario}>
                  Lectura obtenida ·{' '}
                  {new Date(lectura.obtenidoEn).toLocaleTimeString('es-CL')}
                </Text>
              ) : null}
              {Number.isFinite(fecha.getTime()) ? (
                <Text style={estilos.fecha}>
                  {fecha.toLocaleString('es-CL', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </Text>
              ) : null}
            </View>
          );
        }}
      />
      <View style={estilos.pie}>
        {puedeEscribir ? (
          <View style={estilos.referencia}>
            {lecturas.preparando ? (
              <Text style={estilos.secundario}>Preparando escáner…</Text>
            ) : lecturas.necesitaConfirmacion ? (
              <Pressable
                accessibilityRole="button"
                disabled={chat.enviando}
                onPress={() =>
                  Alert.alert(
                    'Confirmar vehículo',
                    'No pudimos comparar el VIN. Confirma que el escáner está conectado al vehículo de este caso.',
                    [
                      { text: 'Volver', style: 'cancel' },
                      {
                        text: 'Confirmar vehículo',
                        onPress: lecturas.confirmarVehiculo,
                      },
                    ],
                  )
                }
              >
                <Text style={estilos.enlace}>Confirmar vehículo conectado</Text>
              </Pressable>
            ) : lecturas.cantidadHabilitadas > 0 ||
              lecturas.disponibilidad().dtcDisponible ? (
              <Text style={estilos.secundario}>Escáner preparado</Text>
            ) : lecturas.disponibilidad().disponible ? (
              <Text style={estilos.secundario}>
                Sin lecturas numéricas disponibles
              </Text>
            ) : (
              <Pressable
                accessibilityRole="button"
                disabled={chat.enviando}
                onPress={() =>
                  lecturas.conectado
                    ? lecturas.preparar()
                    : alConectar && solicitarSalida(alConectar)
                }
              >
                <Text style={estilos.enlace}>
                  {lecturas.conectado
                    ? 'Preparar lecturas'
                    : 'Conectar escáner'}
                </Text>
              </Pressable>
            )}
            {lecturas.error ? (
              <Text style={estilos.error}>{lecturas.error}</Text>
            ) : null}
          </View>
        ) : null}
        {chat.historico ? (
          <View style={estilos.referencia}>
            <Text style={estilos.secundario}>
              Histórico seleccionado:{' '}
              {chat.historico.titulo ?? 'Registro de mediciones'}
              {chat.historico.inicio
                ? ` · ${new Date(chat.historico.inicio).toLocaleString(
                    'es-CL',
                  )}`
                : ''}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Quitar histórico seleccionado"
              disabled={chat.enviando || !!chat.pendiente || chat.cargando}
              onPress={chat.quitarHistorico}
            >
              <Text style={estilos.enlace}>Quitar histórico</Text>
            </Pressable>
          </View>
        ) : null}
        {chat.error ? (
          <Text accessibilityRole="alert" style={estilos.error}>
            {chat.error}
          </Text>
        ) : null}
        {!chat.historialDisponible && !chat.cargando ? (
          <Pressable accessibilityRole="button" onPress={() => chat.recargar()}>
            <Text style={estilos.enlace}>Reintentar carga</Text>
          </Pressable>
        ) : null}
        {chat.enviando ? (
          <View style={estilos.progreso}>
            <ActivityIndicator size="small" color={colores.primario} />
            <Text style={estilos.secundario}>{chat.estadoEnvio}</Text>
          </View>
        ) : null}
        {acceso && chat.pendiente && !chat.enviando ? (
          <View style={estilos.pendiente}>
            <Text style={estilos.secundario}>
              {chat.puedeReintentar
                ? 'Hay un envío pendiente de confirmar.'
                : 'Revisa el historial antes de iniciar otra consulta.'}
            </Text>
            <View style={estilos.accionesPendiente}>
              <Pressable
                accessibilityRole="button"
                disabled={chat.cargando}
                onPress={() => chat.recargar()}
              >
                <Text style={estilos.enlace}>Revisar historial</Text>
              </Pressable>
              {puedeEscribir &&
              chat.puedeReintentar &&
              chat.historialDisponible ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={chat.cargando}
                  onPress={() => chat.enviar()}
                >
                  <Text style={estilos.enlace}>Reintentar envío</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={chat.cargando}
                onPress={descartar}
              >
                <Text style={estilos.secundario}>Descartar pendiente</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {acceso && !chat.permiso?.puedeEscribir ? (
          <Text style={estilos.secundario}>
            Solo lectura · {chat.permiso?.motivo}
          </Text>
        ) : null}
        {puedeEscribir ? (
          <>
            {audioDescartado ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  estilos.avisoAudioDescartado,
                  {
                    opacity: avisoDescarte,
                    transform: [
                      {
                        translateY: avisoDescarte.interpolate({
                          inputRange: [0, 1],
                          outputRange: [8, 0],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <Animated.View
                  style={{
                    transform: [
                      {
                        scale: avisoDescarte.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.6, 1],
                        }),
                      },
                      {
                        rotate: avisoDescarte.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['-20deg', '0deg'],
                        }),
                      },
                    ],
                  }}
                >
                  <Svg
                    width={20}
                    height={20}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke={colores.error}
                    strokeWidth={1.8}
                  >
                    <Path
                      d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </Svg>
                </Animated.View>
                <Text
                  accessibilityLiveRegion="polite"
                  style={[estilos.secundario, { color: colores.error }]}
                >
                  Audio descartado
                </Text>
              </Animated.View>
            ) : null}
            {voz.activo && voz.estado !== 'enviando' ? (
              <View style={estilos.controlVoz}>
                <View style={estilos.filaVoz}>
                  {voz.estado === 'grabando' ? (
                    <View style={estilos.puntoGrabacion} />
                  ) : null}
                  {['preparando', 'deteniendo', 'transcribiendo'].includes(
                    voz.estado,
                  ) ? (
                    <ActivityIndicator size="small" color={colores.primario} />
                  ) : null}
                  <Text
                    accessibilityLiveRegion="polite"
                    style={estilos.secundario}
                  >
                    {voz.estado === 'preparando'
                      ? 'Preparando micrófono…'
                      : voz.estado === 'transcribiendo'
                      ? 'Transcribiendo…'
                      : voz.estado === 'deteniendo'
                      ? 'Preparando audio…'
                      : `${
                          voz.estado === 'grabando' ? 'Grabando' : 'Audio'
                        } · ${Math.floor(voz.segundos / 60)}:${String(
                          voz.segundos % 60,
                        ).padStart(2, '0')}`}
                  </Text>
                </View>
                {['grabando', 'preparando', 'listo'].includes(voz.estado) ? (
                  <View style={estilos.guiaDescarte}>
                    <Animated.View
                      style={{
                        opacity: avanceDescarte.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.35, 1],
                        }),
                        transform: [
                          {
                            scale: avanceDescarte.interpolate({
                              inputRange: [0, 1],
                              outputRange: [0.85, 1.2],
                            }),
                          },
                        ],
                      }}
                    >
                      <Svg
                        width={22}
                        height={22}
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke={colores.error}
                        strokeWidth={1.8}
                      >
                        <Path
                          d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </Svg>
                    </Animated.View>
                    <Animated.Text
                      style={[
                        estilos.secundario,
                        estilos.textoGuiaDescarte,
                        {
                          opacity: avanceDescarte.interpolate({
                            inputRange: [0, 1],
                            outputRange: [1, 0.3],
                          }),
                          transform: [
                            {
                              translateX: avanceDescarte.interpolate({
                                inputRange: [0, 1],
                                outputRange: [0, -12],
                              }),
                            },
                          ],
                        },
                      ]}
                    >
                      {voz.estado === 'listo'
                        ? 'Suelta para enviar · ← Desliza para cancelar'
                        : '← Desliza para cancelar'}
                    </Animated.Text>
                  </View>
                ) : null}
                {voz.estado === 'error' ? (
                  <View style={estilos.accionesPendiente}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        voz.tieneTexto
                          ? 'Reintentar envío de voz'
                          : 'Reintentar transcripción'
                      }
                      disabled={bloqueoVoz}
                      onPress={() => voz.reintentar()}
                    >
                      <Text style={estilos.enlace}>Reintentar</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Descartar audio"
                      onPress={() => voz.descartar()}
                    >
                      <Text style={estilos.secundario}>Descartar</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ) : null}
            {voz.error ? (
              <Text accessibilityRole="alert" style={estilos.error}>
                {voz.error}
              </Text>
            ) : null}
            {voz.necesitaAjustes ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => Linking.openSettings().catch(() => undefined)}
              >
                <Text style={estilos.enlace}>Abrir ajustes</Text>
              </Pressable>
            ) : null}
            <View style={estilos.compositor}>
              <TextInput
                accessibilityLabel="Mensaje al asistente"
                placeholder="Escribe un mensaje"
                placeholderTextColor={colores.textoSecundario}
                value={chat.borrador}
                onChangeText={chat.establecerBorrador}
                editable={
                  chat.historialDisponible &&
                  !chat.pendiente &&
                  !chat.enviando &&
                  !chat.cargando &&
                  !voz.activo
                }
                multiline
                maxLength={4000}
                style={estilos.campo}
              />
              {!chat.borrador.trim() || voz.activo ? (
                <View
                  {...gestoVoz.current.panHandlers}
                  accessibilityRole="button"
                  accessibilityLabel="Grabar consulta de voz"
                  accessibilityHint="Mantén pulsado para grabar. Suelta para enviar o desliza a la izquierda para cancelar."
                  accessibilityState={{
                    disabled: !puedeGrabar,
                    busy: voz.ocupado,
                  }}
                  style={estilos.soporteMicrofono}
                >
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      estilos.haloMicrofono,
                      {
                        backgroundColor: colores.primario,
                        opacity: pulsoMicrofono.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.14, 0.3],
                        }),
                        transform: [
                          {
                            scale: pulsoMicrofono.interpolate({
                              inputRange: [0, 1],
                              outputRange: [1.15, 1.55],
                            }),
                          },
                        ],
                      },
                      !sosteniendo && estilos.haloOculto,
                    ]}
                  />
                  <Animated.View
                    pointerEvents="none"
                    style={[
                      estilos.microfono,
                      sosteniendo && estilos.microfonoActivo,
                      !puedeGrabar &&
                        !['preparando', 'grabando', 'listo'].includes(
                          voz.estado,
                        ) &&
                        estilos.deshabilitado,
                      {
                        transform: [
                          {
                            translateX: avanceDescarte.interpolate({
                              inputRange: [0, 1],
                              outputRange: [0, -28],
                            }),
                          },
                          { scale: escalaMicrofono },
                        ],
                      },
                    ]}
                  >
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        StyleSheet.absoluteFill,
                        estilos.fondoDescarte,
                        {
                          opacity: avanceDescarte,
                          backgroundColor: colores.error,
                        },
                      ]}
                    />
                    <Svg
                      width={22}
                      height={22}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke={
                        ['preparando', 'grabando', 'listo'].includes(voz.estado)
                          ? '#FFFFFF'
                          : colores.texto
                      }
                      strokeWidth={1.8}
                    >
                      <Path
                        d="M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0V5ZM6 10v1a6 6 0 0 0 12 0v-1M12 17v4M9 21h6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </Svg>
                  </Animated.View>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Enviar mensaje"
                  accessibilityState={{
                    disabled: !puedeEnviar,
                    busy: chat.enviando,
                  }}
                  disabled={!puedeEnviar}
                  style={[
                    estilos.enviar,
                    !puedeEnviar && estilos.deshabilitado,
                  ]}
                  onPress={() => {
                    seguirFinal.current = true;
                    chat.enviar().catch(() => undefined);
                  }}
                >
                  <Text style={estilos.textoEnviar}>↑</Text>
                </Pressable>
              )}
            </View>
          </>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

const estilosBase = StyleSheet.create({
  soporteMicrofono: {
    width: 44,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  haloMicrofono: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  fondoDescarte: { borderRadius: 14 },
  haloOculto: { opacity: 0 },
  guiaDescarte: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 32,
  },
  textoGuiaDescarte: { flexShrink: 1 },
  avisoAudioDescartado: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 36,
    paddingHorizontal: 4,
  },
  microfonoActivo: { backgroundColor: '#10A37F' },
  controlVoz: { gap: 4, paddingHorizontal: 4, paddingVertical: 4 },
  filaVoz: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  puntoGrabacion: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF9C94',
  },
  microfono: {
    width: 44,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#202023',
  },
  referencia: { gap: 6, paddingVertical: 6 },
  pantalla: { flex: 1, backgroundColor: '#0D0D0E' },
  cabecera: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#2D2D31',
  },
  volver: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#202023',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flecha: { color: '#F4F4F5', fontSize: 30, lineHeight: 32 },
  identificacion: { flex: 1, gap: 4 },
  titulo: { color: '#F4F4F5', fontSize: 19, fontWeight: '700' },
  subtitulo: { color: '#96969D', fontSize: 12, lineHeight: 17 },
  historial: {
    flexGrow: 1,
    paddingHorizontal: 18,
    paddingTop: 20,
    paddingBottom: 16,
    gap: 14,
  },
  anteriores: { alignSelf: 'center', padding: 10, marginBottom: 8 },
  mensaje: { maxWidth: '94%', padding: 15, borderRadius: 15, gap: 8 },
  mensajeTrabajador: {
    alignSelf: 'flex-end',
    backgroundColor: '#10251F',
    borderBottomRightRadius: 4,
  },
  mensajeAsistente: {
    alignSelf: 'flex-start',
    backgroundColor: '#171719',
    borderBottomLeftRadius: 4,
  },
  autor: { color: '#A1A1AA', fontSize: 11, fontWeight: '600' },
  textoMensaje: { color: '#E6E6EA', fontSize: 15, lineHeight: 23 },
  fecha: { color: '#96969D', fontSize: 10, alignSelf: 'flex-end' },
  avisoLongitud: { color: '#A1A1AA', fontSize: 11 },
  pie: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#2D2D31',
    backgroundColor: '#171719',
  },
  compositor: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  campo: {
    flex: 1,
    minHeight: 48,
    maxHeight: 140,
    paddingHorizontal: 14,
    paddingVertical: 12,
    textAlignVertical: 'top',
    borderRadius: 14,
    backgroundColor: '#101011',
    color: '#E6E6EA',
    fontSize: 15,
  },
  enviar: {
    height: 46,
    width: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: '#10A37F',
  },
  textoEnviar: {
    color: '#FEFEFE',
    fontSize: 28,
    fontWeight: '700',
    lineHeight: 32,
  },
  deshabilitado: { opacity: 0.4 },
  enlace: {
    color: '#4DDBB7',
    fontSize: 12,
    fontWeight: '700',
    paddingVertical: 8,
  },
  secundario: { color: '#96969D', fontSize: 12, lineHeight: 18 },
  error: { color: '#FF9C94', fontSize: 12, lineHeight: 18 },
  pendiente: { gap: 4 },
  accionesPendiente: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    columnGap: 16,
    rowGap: 3,
  },
  progreso: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  vacio: { color: '#96969D', fontSize: 14, textAlign: 'center', marginTop: 36 },
});
