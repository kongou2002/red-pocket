package app.redpocket.nearby

import android.os.Bundle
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
class RpNearbyModule : Module() {
  private val strategy = Strategy.P2P_CLUSTER
  private var client: ConnectionsClient? = null
  private var serviceId = "app.redpocket.mesh"
  private var localName = "Red Pocket"
  private val connected = mutableMapOf<String, String>() // endpointId -> name
  private val pending = mutableMapOf<String, String>()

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

    Function("send") { endpointId: String, text: String ->
      client?.sendPayload(endpointId, Payload.fromBytes(text.toByteArray(Charsets.UTF_8)))
    }

    Function("broadcast") { text: String ->
      val ids = connected.keys.toList()
      if (ids.isNotEmpty()) client?.sendPayload(ids, Payload.fromBytes(text.toByteArray(Charsets.UTF_8)))
    }

    OnDestroy { stopAll() }
  }

  private fun stopAll() {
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

  private val discovery = object : EndpointDiscoveryCallback() {
    override fun onEndpointFound(endpointId: String, info: DiscoveredEndpointInfo) {
      if (info.serviceId != serviceId || connected.containsKey(endpointId)) return
      // Both sides discover each other; the lexically smaller name asks, which avoids most double requests.
      if (localName > info.endpointName) return
      client?.requestConnection(localName, endpointId, lifecycle)
        ?.addOnFailureListener { e -> status("connect to ${info.endpointName} failed: ${e.message}") }
    }

    override fun onEndpointLost(endpointId: String) {}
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
        status("linked")
        emitNeighbours()
      }
    }

    override fun onDisconnected(endpointId: String) {
      connected.remove(endpointId)
      emitNeighbours()
    }
  }

  private val payloads = object : PayloadCallback() {
    override fun onPayloadReceived(endpointId: String, payload: Payload) {
      val bytes = payload.asBytes() ?: return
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
