// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "LookfarHelper",
    platforms: [.macOS(.v15)],
    products: [
        .executable(name: "lookfar-helper", targets: ["lookfar-helper"]),
    ],
    targets: [
        // Everything testable lives in LookfarCore; the executable is a thin stdin/stdout loop.
        .target(name: "LookfarCore"),
        .executableTarget(name: "lookfar-helper", dependencies: ["LookfarCore"]),
        .testTarget(name: "LookfarCoreTests", dependencies: ["LookfarCore"]),
    ]
)
