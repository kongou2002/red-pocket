package app.redpocket.nearby

import android.bluetooth.BluetoothManager
import android.content.Context
import android.location.LocationManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import com.google.android.gms.nearby.Nearby
import com.google.android.gms.nearby.connection.AdvertisingOptions
import com.google.android.gms.nearby.connection.ConnectionInfo
import com.google.android.gms.nearby.connection.ConnectionLifecycleCallback
import com.google.android.gms.nearby.connection.ConnectionResolution
import com.google.android.gms.nearby.connection.ConnectionsClient
import com.google.android.gms.nearby.connection.ConnectionsStatusCodes
import com.google.android.gms.nearby.connection.DiscoveredEndpointInfo
import com.google.android.gms.nearby.connection.DiscoveryOptions
import com.google.android.gms.nearby.connection.EndpointDiscoveryCallback
import com.google.android.gms.nearby.connection.Payload
import com.google.android.gms.nearby.connection.PayloadCallback
import com.google.android.gms.nearby.connection.PayloadTransferUpdate
import com.google.android.gms.nearby.connection.Strategy
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Google Nearby Connections as the envelope mesh's link layer. P2P_CLUSTER lets every phone advertise and discover
 * at once and hold several connections (M-to-N), which is what a relay mesh needs. Connections are accepted
 * automatically: the payloads are signed transactions and signed snapshots that every hop verifies anyway, so the
 * link itself needs no trust.
 */
/** Same limit as MAX_FRAME_BYTES in shared/peers.ts: a gift packet is ~3.5 KB. */
private const val MAX_FRAME_BYTES = 8 * 1024

class RpNearbyModule : Module() {
  private val strategy = Strategy.P2P_CLUSTER
  private var client: ConnectionsClient? = null
  private var serviceId = "app.redpocket.mesh"
  private var localName = "Red Pocket"
  private val connected = mutableMapOf<String, String>() // endpointId -> name
  private val pending = mutableMapOf<String, String>()
  private val found = mutableMapOf<String, String>() // discovered, not necessarily connected
  private val attempts = mutableMapOf<String, Int>()
  private val main = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("RpNearby")
    Events("onStatus", "onNeighbours", "onPayload")

    Function("isAvailable") {
      try {
        Class.forName("com.google.android.gms.nearby.Nearby")
        true
      } catch (e: Throwable) {
        false
      }
    }

    AsyncFunction("start") { name: String, service: String, promise: Promise ->
      val ctx = appContext.reactContext ?: return@AsyncFunction promise.reject("E_NO_CONTEXT", "No React context", null)
      stopAll()
      localName = name
      serviceId = service
      val c = Nearby.getConnectionsClient(ctx)
      client = c
      status("starting")
      c.startAdvertising(localName, serviceId, lifecycle, AdvertisingOptions.Builder().setStrategy(strategy).build())
        .addOnSuccessListener { status("advertising") }
        .addOnFailureListener { e -> status("advertise failed: ${e.message}") }
      c.startDiscovery(serviceId, discovery, DiscoveryOptions.Builder().setStrategy(strategy).build())
        .addOnSuccessListener {
          status("searching")
          promise.resolve(null)
        }
        .addOnFailureListener { e ->
          status("discovery failed: ${e.message}")
          promise.reject("E_DISCOVERY", e.message ?: "discovery failed", e)
        }
    }

    Function("stop") { stopAll() }

    // What the radios need, so the app can say exactly what to switch on.
    Function("radioState") {
      val ctx = appContext.reactContext
      val bt = try {
        (ctx?.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter?.isEnabled ?: false
      } catch (e: Throwable) { false }
      val loc = try {
        val lm = ctx?.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        if (lm == null) false else if (Build.VERSION.SDK_INT >= 28) lm.isLocationEnabled else true
      } catch (e: Throwable) { false }
      val wifi = try {
        (ctx?.applicationContext?.getSystemService(Context.WIFI_SERVICE) as? WifiManager)?.isWifiEnabled ?: false
      } catch (e: Throwable) { false }
      mapOf("bluetooth" to bt, "location" to loc, "wifi" to wifi, "sdk" to Build.VERSION.SDK_INT)
    }

    Function("send") { endpointId: String, text: String ->
      val bytes = text.toByteArray(Charsets.UTF_8)
      if (bytes.size <= MAX_FRAME_BYTES) client?.sendPayload(endpointId, Payload.fromBytes(bytes))
    }

    Function("broadcast") { text: String ->
      val ids = connected.keys.toList()
      val bytes = text.toByteArray(Charsets.UTF_8)
      if (ids.isNotEmpty() && bytes.size <= MAX_FRAME_BYTES) client?.sendPayload(ids, Payload.fromBytes(bytes))
    }

    OnDestroy { stopAll() }
  }

  private fun stopAll() {
    main.removeCallbacksAndMessages(null)
    found.clear()
    attempts.clear()
    client?.let {
      it.stopAdvertising()
      it.stopDiscovery()
      it.stopAllEndpoints()
    }
    client = null
    connected.clear()
    pending.clear()
    emitNeighbours()
    status("off")
  }

  private fun status(s: String) = sendEvent("onStatus", Bundle().apply { putString("status", s) })

  private fun emitNeighbours() {
    val list = ArrayList<Bundle>()
    for ((id, name) in connected) list.add(Bundle().apply { putString("id", id); putString("name", name) })
    sendEvent("onNeighbours", Bundle().apply { putParcelableArrayList("peers", list) })
  }

  private fun request(endpointId: String) {
    val name = found[endpointId] ?: return
    if (connected.containsKey(endpointId) || pending.containsKey(endpointId)) return
    val n = (attempts[endpointId] ?: 0) + 1
    attempts[endpointId] = n
    client?.requestConnection(localName, endpointId, lifecycle)
      ?.addOnFailureListener { e ->
        if (n < 4) {
          status("retrying ${name.substringBefore('|')} ($n)")
          main.postDelayed({ request(endpointId) }, 2500L * n)
        } else {
          status("connect to ${name.substringBefore('|')} failed: ${e.message}")
        }
      }
  }

  private val discovery = object : EndpointDiscoveryCallback() {
    override fun onEndpointFound(endpointId: String, info: DiscoveredEndpointInfo) {
      if (info.serviceId != serviceId || connected.containsKey(endpointId)) return
      found[endpointId] = info.endpointName
      attempts.remove(endpointId)
      // Both sides discover each other; the lexically smaller name asks first, which avoids most double requests.
      // The other side asks too if nothing happened after a few seconds (lost request, one-way discovery).
      if (localName < info.endpointName) request(endpointId)
      else main.postDelayed({ request(endpointId) }, 7000L)
    }

    override fun onEndpointLost(endpointId: String) {
      found.remove(endpointId)
    }
  }

  private val lifecycle = object : ConnectionLifecycleCallback() {
    override fun onConnectionInitiated(endpointId: String, info: ConnectionInfo) {
      pending[endpointId] = info.endpointName
      client?.acceptConnection(endpointId, payloads)
    }

    override fun onConnectionResult(endpointId: String, result: ConnectionResolution) {
      val name = pending.remove(endpointId) ?: endpointId
      if (result.status.statusCode == ConnectionsStatusCodes.STATUS_OK) {
        connected[endpointId] = name
        attempts.remove(endpointId)
        status("linked")
        emitNeighbours()
      } else if (found.containsKey(endpointId)) {
        main.postDelayed({ request(endpointId) }, 3000L)
      }
    }

    override fun onDisconnected(endpointId: String) {
      connected.remove(endpointId)
      emitNeighbours()
      status(if (connected.isEmpty()) "searching" else "linked")
      // still discoverable: reconnect
      if (found.containsKey(endpointId)) main.postDelayed({ request(endpointId) }, 3000L)
    }
  }

  private val payloads = object : PayloadCallback() {
    override fun onPayloadReceived(endpointId: String, payload: Payload) {
      val bytes = payload.asBytes() ?: return
      if (bytes.size > MAX_FRAME_BYTES) return // oversized frame: drop before it reaches JS
      sendEvent(
        "onPayload",
        Bundle().apply {
          putString("from", endpointId)
          putString("fromName", connected[endpointId] ?: endpointId)
          putString("text", String(bytes, Charsets.UTF_8))
        },
      )
    }

    override fun onPayloadTransferUpdate(endpointId: String, update: PayloadTransferUpdate) {}
  }
}
