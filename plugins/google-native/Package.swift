// swift-tools-version: 5.9
import PackageDescription

// The Maps 3D SDK exists for Swift Package Manager only and needs iOS 16. There is
// no podspec: the plugin can be linked once the iOS project uses SPM.
let package = Package(
    name: "CodrivemateGoogleNative",
    platforms: [.iOS(.v16)],
    products: [
        .library(name: "CodrivemateGoogleNative", targets: ["GoogleNativePlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0"),
        .package(url: "https://github.com/googlemaps/ios-maps-3d-sdk", exact: "1.0.0")
    ],
    targets: [
        .target(
            name: "GoogleNativePlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                .product(name: "GoogleMaps3D", package: "ios-maps-3d-sdk")
            ],
            path: "ios/Sources/GoogleNativePlugin")
    ]
)
