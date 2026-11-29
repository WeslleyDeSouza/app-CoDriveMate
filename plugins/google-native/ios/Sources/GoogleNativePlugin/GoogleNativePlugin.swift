import Capacitor
import Foundation
import GoogleMaps3D
import SwiftUI
import UIKit

/// The camera the web side sets; the map follows it.
final class SceneCameraModel: ObservableObject {
    @Published var camera: Camera

    init(_ camera: Camera) { self.camera = camera }
}

/// Google's photorealistic 3D map without controls.
struct SceneMapView: View {
    @ObservedObject var model: SceneCameraModel
    let mode: MapMode

    var body: some View {
        GoogleMaps3D.Map(camera: $model.camera, mode: mode)
            .ignoresSafeArea()
    }
}

/// One photorealistic 3D map of Google behind the web view. The web side draws the car on
/// top and sets the camera for every frame; touches stay with the web view.
/// NOT compiled or run yet (needs macOS, Xcode 16 and an iOS project on Swift Package Manager).
@objc(GoogleNativePlugin)
public class GoogleNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "GoogleNativePlugin"
    public let jsName = "GoogleNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "create", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "destroy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setFrame", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setCamera", returnType: CAPPluginReturnPromise)
    ]

    private var host: UIHostingController<SceneMapView>?
    private var model: SceneCameraModel?
    private var key = ""

    @objc func create(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty,
              let frame = Self.frame(call.getObject("frame")),
              let camera = Self.camera(call.getObject("camera")) else {
            return call.reject("Invalid map options")
        }
        let mode: MapMode = call.getBool("labels", false) ? .hybrid : .satellite
        onMain {
            guard let webView = self.bridge?.webView else { return call.reject("No web view") }
            self.removeMap()
            // Must be set before the first map exists; whether a later change is taken is undocumented.
            if key != self.key {
                GoogleMaps3D.Map.apiKey = key
                self.key = key
            }

            let model = SceneCameraModel(camera)
            let host = UIHostingController(rootView: SceneMapView(model: model, mode: mode))
            if #available(iOS 16.4, *) { host.safeAreaRegions = [] }
            host.view.frame = frame
            host.view.layer.cornerRadius = 18
            host.view.clipsToBounds = true
            // The web view handles all touches.
            host.view.isUserInteractionEnabled = false

            webView.isOpaque = false
            webView.backgroundColor = .clear
            webView.scrollView.backgroundColor = .clear
            self.bridge?.viewController?.addChild(host)
            // Capacitor's root view is the web view itself, so the map goes below its content.
            webView.scrollView.insertSubview(host.view, at: 0)
            host.didMove(toParent: self.bridge?.viewController)

            self.host = host
            self.model = model
            call.resolve()
        }
    }

    @objc func destroy(_ call: CAPPluginCall) {
        onMain {
            self.removeMap()
            call.resolve()
        }
    }

    @objc func setFrame(_ call: CAPPluginCall) {
        guard let frame = Self.frame(call.getObject("frame")) else { return call.reject("Invalid frame") }
        onMain {
            guard let host = self.host else { return call.reject("No map") }
            host.view.frame = frame
            call.resolve()
        }
    }

    @objc func setCamera(_ call: CAPPluginCall) {
        guard let camera = Self.camera(call.getObject("camera")) else { return call.reject("Invalid camera") }
        onMain {
            guard let model = self.model else { return call.reject("No map") }
            model.camera = camera
            call.resolve()
        }
    }

    private func onMain(_ action: @escaping @MainActor () -> Void) {
        DispatchQueue.main.async {
            MainActor.assumeIsolated { action() }
        }
    }

    @MainActor
    private func removeMap() {
        guard let host else { return }
        host.willMove(toParent: nil)
        host.view.removeFromSuperview()
        host.removeFromParent()
        self.host = nil
        self.model = nil
    }

    private static func number(_ value: Any?) -> Double? {
        (value as? NSNumber)?.doubleValue
    }

    private static func frame(_ object: JSObject?) -> CGRect? {
        guard let object, let x = number(object["x"]), let y = number(object["y"]),
              let width = number(object["width"]), let height = number(object["height"]) else { return nil }
        return CGRect(x: x, y: y, width: width, height: height)
    }

    /// `altitude` is the height of the point looked at, in metres above sea level.
    private static func camera(_ object: JSObject?) -> Camera? {
        guard let object, let lat = number(object["lat"]), let lon = number(object["lon"]),
              let altitude = number(object["altitude"]), let heading = number(object["heading"]),
              let tilt = number(object["tilt"]), let range = number(object["range"]),
              let fov = number(object["fov"]) else { return nil }
        return Camera(
            center: LatLngAltitude(latitude: lat, longitude: lon, altitude: altitude),
            heading: heading,
            tilt: tilt,
            roll: 0,
            range: range,
            fieldOfView: .degrees(fov))
    }
}
