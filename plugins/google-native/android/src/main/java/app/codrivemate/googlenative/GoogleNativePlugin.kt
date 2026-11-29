package app.codrivemate.googlenative

import android.graphics.Color
import android.view.ViewGroup
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.gms.maps3d.GoogleMap3D
import com.google.android.gms.maps3d.Map3DInitConfig
import com.google.android.gms.maps3d.Map3DView
import com.google.android.gms.maps3d.OnMap3DViewReadyCallback
import com.google.android.gms.maps3d.model.Camera
import com.google.android.gms.maps3d.model.LatLngAltitude
import com.google.android.gms.maps3d.model.Map3DMode

/**
 * One photorealistic 3D map of Google behind the web view (Maps 3D SDK for Android). The web
 * side draws the car on top and sets the camera for every frame; touches stay with the web view.
 *
 * The SDK takes its key from the manifest only (see build.gradle), so the `key` of `create`
 * is not used here, and the camera has no field of view to set.
 * NOT compiled or run yet (needs JDK 21 and a device with Google Play services).
 */
@CapacitorPlugin(name = "GoogleNative")
class GoogleNativePlugin : Plugin() {
    private var view: Map3DView? = null
    private var map: GoogleMap3D? = null
    private var pendingCreate: PluginCall? = null

    @PluginMethod
    fun create(call: PluginCall) {
        val frame = call.getObject("frame") ?: return call.reject("No frame")
        val camera = cameraOf(call) ?: return call.reject("Invalid camera")
        val mode = if (call.getBoolean("labels", false) == true) Map3DMode.HYBRID else Map3DMode.SATELLITE
        activity.runOnUiThread {
            removeMap()
            try {
                val web = bridge.webView
                val parent = web.parent as ViewGroup
                val config = Map3DInitConfig.create(
                    mapMode = mode,
                    centerLat = camera.center.latitude,
                    centerLng = camera.center.longitude,
                    centerAlt = camera.center.altitude,
                    heading = camera.heading ?: 0.0,
                    tilt = camera.tilt ?: 0.0,
                    range = camera.range ?: 100.0,
                )
                val created = Map3DView(context, config)
                // Only one such view may exist; the web view handles all touches.
                created.setOnTouchListener { _, _ -> true }
                web.setBackgroundColor(Color.TRANSPARENT)
                parent.addView(created, 0, ViewGroup.LayoutParams(1, 1))
                place(created, frame)
                view = created
                pendingCreate = call
                created.onCreate(null)
                created.onStart()
                created.onResume()
                created.getMap3DViewAsync(object : OnMap3DViewReadyCallback {
                    override fun onMap3DViewReady(googleMap3D: GoogleMap3D) {
                        activity.runOnUiThread {
                            if (view !== created) return@runOnUiThread
                            map = googleMap3D
                            googleMap3D.setCamera(camera)
                            pendingCreate?.resolve()
                            pendingCreate = null
                        }
                    }

                    override fun onError(error: Exception) {
                        activity.runOnUiThread {
                            if (view !== created) return@runOnUiThread
                            val failed = pendingCreate
                            pendingCreate = null
                            removeMap()
                            failed?.reject(error.message ?: "Google 3D map failed")
                        }
                    }
                })
            } catch (error: Exception) {
                pendingCreate = null
                removeMap()
                call.reject(error.message ?: "Google 3D map failed")
            }
        }
    }

    @PluginMethod
    fun destroy(call: PluginCall) {
        activity.runOnUiThread {
            removeMap()
            call.resolve()
        }
    }

    @PluginMethod
    fun setFrame(call: PluginCall) {
        val frame = call.getObject("frame") ?: return call.reject("No frame")
        activity.runOnUiThread {
            val current = view ?: return@runOnUiThread call.reject("No map")
            place(current, frame)
            call.resolve()
        }
    }

    @PluginMethod
    fun setCamera(call: PluginCall) {
        val camera = cameraOf(call) ?: return call.reject("Invalid camera")
        activity.runOnUiThread {
            val current = map ?: return@runOnUiThread call.reject("No map")
            current.setCamera(camera)
            call.resolve()
        }
    }

    override fun handleOnStart() {
        view?.onStart()
    }

    override fun handleOnResume() {
        view?.onResume()
    }

    override fun handleOnPause() {
        view?.onPause()
    }

    override fun handleOnStop() {
        view?.onStop()
    }

    override fun handleOnDestroy() {
        removeMap()
    }

    private fun removeMap() {
        pendingCreate?.reject("Map removed")
        pendingCreate = null
        map = null
        val current = view ?: return
        view = null
        current.onPause()
        current.onStop()
        current.onDestroy()
        (current.parent as? ViewGroup)?.removeView(current)
    }

    private fun place(target: Map3DView, frame: JSObject) {
        val d = context.resources.displayMetrics.density
        val web = bridge.webView
        target.x = web.x + (frame.optDouble("x") * d).toFloat()
        target.y = web.y + (frame.optDouble("y") * d).toFloat()
        target.layoutParams = target.layoutParams.apply {
            width = (frame.optDouble("width") * d).toInt()
            height = (frame.optDouble("height") * d).toInt()
        }
    }

    /** `altitude` is the height of the point looked at, in metres above sea level. */
    private fun cameraOf(call: PluginCall): Camera? {
        val camera = call.getObject("camera") ?: return null
        val values = listOf("lat", "lon", "altitude", "heading", "tilt", "range").map { camera.optDouble(it) }
        if (values.any { it.isNaN() }) return null
        val (lat, lon, altitude, heading, tilt) = values
        return Camera(LatLngAltitude(lat, lon, altitude), heading, tilt, 0.0, values[5])
    }
}
