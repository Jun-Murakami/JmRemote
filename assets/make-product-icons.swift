// Makes every product icon file from the 1024 px sources in assets/Icons:
//
//   - the eight JUCE products (repositories next to JmRemote): cmake/icon.png (a copy), icon.ico,
//     icon.icns and webui/public/favicon.ico (the same file as icon.ico);
//   - the plug-in lists of the phone and of the hub window: web/src/design/productIcons/*.png,
//     120 px (sharp up to 40 pt at 3x), without the transparent margin of the sources.
//
// Run on a Mac (needs AppKit and iconutil), from the JmRemote folder:
//   swift assets/make-product-icons.swift

import AppKit

let fm = FileManager.default
let repo = URL(fileURLWithPath: fm.currentDirectoryPath)
let sources = repo.appendingPathComponent("assets/Icons")
let listIcons = repo.appendingPathComponent("web/src/design/productIcons")
let juceProducts = ["ZeroEQ", "ZeroComp", "ZeroLimit", "ZeroGate", "ZeroStrip", "TinyVU", "TestTone", "MixCompare"]
let synths = ["synth80", "synth80fx", "synth81z"]
/// The tile inside the 1024 px canvas; the rest is transparent margin.
let tile = CGRect(x: 56, y: 56, width: 913, height: 913)

func load(_ name: String) -> CGImage {
    guard let data = try? Data(contentsOf: sources.appendingPathComponent("\(name).png")),
          let image = NSBitmapImageRep(data: data)?.cgImage, image.width == 1024, image.height == 1024
    else { fatalError("assets/Icons/\(name).png is not a 1024 px PNG") }
    return image
}

func resized(_ image: CGImage, _ size: Int) -> CGContext {
    let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: size * 4,
                        space: CGColorSpace(name: CGColorSpace.sRGB)!,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.interpolationQuality = .high
    ctx.draw(image, in: CGRect(x: 0, y: 0, width: size, height: size))
    return ctx
}

func png(_ ctx: CGContext) -> Data {
    NSBitmapImageRep(cgImage: ctx.makeImage()!).representation(using: .png, properties: [:])!
}

func le(_ v: Int, _ bytes: Int) -> [UInt8] { (0..<bytes).map { UInt8((v >> (8 * $0)) & 0xff) } }

/// 32-bit BMP icon image: header, BGRA rows bottom-up, then the 1-bit mask (1 = transparent).
func dib(_ ctx: CGContext) -> Data {
    let n = ctx.width
    let p = ctx.data!.assumingMemoryBound(to: UInt8.self)
    let maskRow = (n + 31) / 32 * 4
    var out = Data(le(40, 4) + le(n, 4) + le(n * 2, 4) + le(1, 2) + le(32, 2) + le(0, 4)
        + le(n * n * 4 + maskRow * n, 4) + le(0, 16))
    var mask = [UInt8](repeating: 0, count: maskRow * n)
    for row in 0..<n {
        for x in 0..<n {
            let i = ((n - 1 - row) * n + x) * 4
            let a = Int(p[i + 3])
            let straight = { (c: UInt8) in a == 0 ? 0 : UInt8(min(255, (Int(c) * 255 + a / 2) / a)) }
            out.append(contentsOf: [straight(p[i + 2]), straight(p[i + 1]), straight(p[i]), UInt8(a)])
            if a == 0 { mask[row * maskRow + x / 8] |= 0x80 >> UInt8(x % 8) }
        }
    }
    out.append(contentsOf: mask)
    return out
}

func ico(_ image: CGImage) -> Data {
    let images = [16, 24, 32, 48, 64, 256].map { size -> (Int, Data) in
        let ctx = resized(image, size)
        return (size, size == 256 ? png(ctx) : dib(ctx))
    }
    var head = Data(le(0, 2) + le(1, 2) + le(images.count, 2))
    var offset = 6 + 16 * images.count
    for (size, data) in images {
        head.append(contentsOf: le(size & 0xff, 1) + le(size & 0xff, 1) + le(0, 2) + le(1, 2) + le(32, 2)
            + le(data.count, 4) + le(offset, 4))
        offset += data.count
    }
    return images.reduce(head) { $0 + $1.1 }
}

func writeIcns(_ image: CGImage, _ file: URL) throws {
    let set = fm.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).iconset")
    try fm.createDirectory(at: set, withIntermediateDirectories: true)
    defer { try? fm.removeItem(at: set) }
    for size in [16, 32, 128, 256, 512] {
        try png(resized(image, size)).write(to: set.appendingPathComponent("icon_\(size)x\(size).png"))
        try png(resized(image, size * 2)).write(to: set.appendingPathComponent("icon_\(size)x\(size)@2x.png"))
    }
    let p = try Process.run(URL(fileURLWithPath: "/usr/bin/iconutil"),
                            arguments: ["-c", "icns", "-o", file.path, set.path])
    p.waitUntilExit()
    guard p.terminationStatus == 0 else { fatalError("iconutil failed for \(file.path)") }
}

for product in juceProducts {
    let name = product.lowercased()
    let image = load(name)
    let root = repo.deletingLastPathComponent().appendingPathComponent(product)
    let source = try Data(contentsOf: sources.appendingPathComponent("\(name).png"))
    try source.write(to: root.appendingPathComponent("cmake/icon.png"))
    let icoData = ico(image)
    try icoData.write(to: root.appendingPathComponent("cmake/icon.ico"))
    try icoData.write(to: root.appendingPathComponent("webui/public/favicon.ico"))
    try writeIcns(image, root.appendingPathComponent("cmake/icon.icns"))
    print("wrote \(product)")
}

try fm.createDirectory(at: listIcons, withIntermediateDirectories: true)
for name in juceProducts.map({ $0.lowercased() }) + synths {
    try png(resized(load(name).cropping(to: tile)!, 120)).write(to: listIcons.appendingPathComponent("\(name).png"))
}
print("wrote \(listIcons.path)")
