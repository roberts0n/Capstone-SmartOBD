package com.obd2demo

import android.Manifest
import android.content.pm.PackageManager
import android.media.MediaMetadataRetriever
import android.media.MediaRecorder
import android.os.Build
import android.os.SystemClock
import android.net.Uri
import androidx.core.content.ContextCompat
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.common.LifecycleState
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ConcurrentHashMap

class AudioConsultaModule(private val contexto: ReactApplicationContext) :
  ReactContextBaseJavaModule(contexto), LifecycleEventListener {
  private val trabajos = Executors.newSingleThreadExecutor()
  private val carpeta = File(contexto.cacheDir, "consultas-voz")
  private var identificador: String? = null
  private var archivo: File? = null
  private var grabador: MediaRecorder? = null
  private val canceladas = ConcurrentHashMap.newKeySet<String>()
  private var inicio = 0L
  private var duracion = 0L
  @Volatile private var primerPlano = contexto.lifecycleState == LifecycleState.RESUMED
  @Volatile private var vigente = true

  init {
    contexto.addLifecycleEventListener(this)
    // retiro grabaciones que hayan quedado tras cerrar el proceso de android
    trabajos.execute { carpeta.listFiles()?.filter { it.isFile }?.forEach { it.delete() } }
  }

  override fun getName() = "AudioConsulta"

  private fun encolarEvento(tarea: () -> Unit) {
    if (!vigente) return
    try { trabajos.execute { if (vigente) tarea() } }
    catch (_: RejectedExecutionException) { }
  }

  private fun evento(id: String?, estado: String, audio: WritableMap? = null) {
    if (!vigente || !contexto.hasActiveReactInstance()) return
    val datos = Arguments.createMap().apply {
      putString("id", id)
      putString("estado", estado)
      if (audio != null) putMap("audio", audio)
    }
    contexto.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit("AudioConsultaEstado", datos)
  }

  private fun limpiar() {
    grabador?.let { r ->
      r.setOnInfoListener(null)
      r.setOnErrorListener(null)
      try { r.stop() } catch (_: Exception) { }
      r.release()
    }
    grabador = null
    archivo?.delete()
    archivo = null
    identificador = null
    duracion = 0
  }

  private fun comprobar(id: String) {
    check(vigente && id == identificador && archivo != null) { "La grabacion ya no esta disponible." }
  }

  private fun datosAudio(): WritableMap = Arguments.createMap().apply {
    putString("id", identificador)
    putString("uri", Uri.fromFile(archivo!!).toString())
    putDouble("duracionMs", duracion.toDouble())
    putDouble("bytes", archivo!!.length().toDouble())
  }

  private fun finalizar(): WritableMap {
    val r = grabador
    if (r != null) {
      grabador = null
      r.setOnInfoListener(null)
      r.setOnErrorListener(null)
      try { r.stop() } finally { r.release() }
      duracion = SystemClock.elapsedRealtime() - inicio
      val metadatos = MediaMetadataRetriever()
      try {
        metadatos.setDataSource(archivo!!.absolutePath)
        duracion = metadatos.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: duracion
      } finally { metadatos.release() }
    }
    check(duracion in 800..61500 && archivo!!.length() in 100..1000000) {
      "Graba entre un segundo y un minuto antes de transcribir."
    }
    return datosAudio()
  }

  @ReactMethod
  fun iniciar(id: String, promesa: Promise) {
    trabajos.execute {
      try {
        check(id.matches(Regex("[a-fA-F0-9-]{36}"))) { "Identificador de grabacion invalido." }
        check(!canceladas.contains(id)) { "La grabacion fue cancelada." }
        check(vigente && primerPlano) { "Abre el chat para grabar." }
        check(ContextCompat.checkSelfPermission(contexto, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
          "Permite el acceso al microfono para grabar."
        }
        limpiar()
        check(carpeta.exists() || carpeta.mkdirs()) { "No se pudo preparar el audio." }
        identificador = id
        archivo = File(carpeta, "$id.m4a")
        @Suppress("DEPRECATION")
        val r = if (Build.VERSION.SDK_INT >= 31) MediaRecorder(contexto) else MediaRecorder()
        grabador = r
        r.setAudioSource(MediaRecorder.AudioSource.MIC)
        r.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
        r.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
        r.setAudioChannels(1)
        r.setAudioSamplingRate(16000)
        r.setAudioEncodingBitRate(64000)
        r.setOutputFile(archivo!!.absolutePath)
        r.setMaxDuration(60000)
        r.setMaxFileSize(850000)
        r.setOnInfoListener { _, que, _ ->
          if (que == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED || que == MediaRecorder.MEDIA_RECORDER_INFO_MAX_FILESIZE_REACHED) {
            encolarEvento {
              if (identificador == id && grabador != null) {
                try { evento(id, "listo", finalizar()) }
                catch (_: Exception) { limpiar(); evento(id, "error") }
              }
            }
          }
        }
        r.setOnErrorListener { _, _, _ -> encolarEvento {
          if (identificador == id) { limpiar(); evento(id, "error") }
        } }
        r.prepare()
        check(primerPlano && vigente && !canceladas.contains(id)) { "La grabacion se interrumpio." }
        r.start()
        inicio = SystemClock.elapsedRealtime()
        promesa.resolve(null)
      } catch (_: Exception) {
        if (identificador == id) limpiar()
        promesa.reject("ERROR_GRABACION", "No se pudo iniciar la grabacion. Revisa el permiso del microfono e intentalo de nuevo.")
      }
    }
  }

  @ReactMethod
  fun detener(id: String, promesa: Promise) {
    trabajos.execute {
      try { comprobar(id); promesa.resolve(finalizar()) }
      catch (_: Exception) {
        if (identificador == id) limpiar()
        promesa.reject("AUDIO_NO_DISPONIBLE", "No se pudo conservar el audio. Graba al menos un segundo e intentalo de nuevo.")
      }
    }
  }

  @ReactMethod
  fun descartar(id: String, promesa: Promise) {
    // marco la cancelacion antes de esperar la cola de preparacion del microfono
    canceladas.add(id)
    trabajos.execute {
      if (identificador == id) limpiar()
      canceladas.remove(id)
      promesa.resolve(null)
    }
  }

  override fun onHostResume() { primerPlano = true }
  override fun onHostPause() {
    primerPlano = false
    if (!vigente) return
    trabajos.execute { val id = identificador; limpiar(); evento(id, "interrumpido") }
  }
  override fun onHostDestroy() = onHostPause()
  override fun invalidate() {
    vigente = false
    primerPlano = false
    contexto.removeLifecycleEventListener(this)
    trabajos.execute { limpiar() }
    trabajos.shutdown()
    super.invalidate()
  }
}

class AudioConsultaPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == "AudioConsulta") AudioConsultaModule(reactContext) else null
  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf("AudioConsulta" to ReactModuleInfo("AudioConsulta", AudioConsultaModule::class.java.name, false, false, false, false))
  }
}
