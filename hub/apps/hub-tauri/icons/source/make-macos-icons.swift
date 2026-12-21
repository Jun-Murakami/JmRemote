// Makes the two macOS-only icon sources of JmRemote Hub from the installer icon (docs/09 §2.1):
//
//   app-icon-macos.png  1024 px. The inside of the installer icon's tile (without its outline and
//                       glow) on Apple's grid: an 824 px squircle at (100, 100). macOS 26 and later
//                       mask app icons to their own squircle; with the art already on that shape no
//                       outline shows at the edges. `cargo tauri icon` turns it into icon.icns.
//   tray-template.png   44 x 44 px (22 pt) menu bar template image: black and transparent only. macOS
//                       draws it white or black to match the menu bar (TrayIconBuilder::icon_templated).
//
// Run on a Mac (needs AppKit):
//   swift make-macos-icons.swift app-icon.png <output folder> [--preview]
// --preview also writes tray-preview.png: the template at 4x on a light and on a dark menu bar.

import AppKit

let args = CommandLine.arguments
guard args.count >= 3, let source = NSImage(contentsOfFile: args[1]) else {
    FileHandle.standardError.write("usage: make-macos-icons <app-icon.png> <out dir> [--preview]\n".data(using: .utf8)!)
    exit(2)
}
let outDir = URL(fileURLWithPath: args[2])
let preview = args.contains("--preview")

func bitmap(_ w: Int, _ h: Int) -> NSBitmapImageRep {
    NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: w, pixelsHigh: h, bitsPerSample: 8,
                     samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                     colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
}

func render(_ rep: NSBitmapImageRep, _ body: (CGContext) -> Void) {
    NSGraphicsContext.saveGraphicsState()
    let g = NSGraphicsContext(bitmapImageRep: rep)!
    NSGraphicsContext.current = g
    g.imageInterpolation = .high
    body(g.cgContext)
    NSGraphicsContext.restoreGraphicsState()
}

func save(_ rep: NSBitmapImageRep, _ name: String) {
    try! rep.representation(using: .png, properties: [:])!.write(to: outDir.appendingPathComponent(name))
    print("wrote \(name)")
}

/// A rounded rectangle whose corners are superellipse quarters (|x|^n + |y|^n = 1), i.e. continuous
/// curvature like Apple's squircle. `radius` is how far from the corner the curve starts.
func squircle(_ rect: CGRect, radius r: CGFloat, n: CGFloat) -> CGPath {
    let path = CGMutablePath()
    let steps = 32
    let corners: [(CGPoint, CGFloat)] = [ // corner centre and the angle its quarter starts at
        (CGPoint(x: rect.maxX - r, y: rect.minY + r), -.pi / 2),
        (CGPoint(x: rect.maxX - r, y: rect.maxY - r), 0),
        (CGPoint(x: rect.minX + r, y: rect.maxY - r), .pi / 2),
        (CGPoint(x: rect.minX + r, y: rect.minY + r), .pi),
    ]
    var first = true
    for (c, start) in corners {
        for i in 0...steps {
            let t = start + (.pi / 2) * CGFloat(i) / CGFloat(steps)
            let ct = cos(t), st = sin(t)
            let p = CGPoint(x: c.x + r * copysign(pow(abs(ct), 2 / n), ct),
                            y: c.y + r * copysign(pow(abs(st), 2 / n), st))
            if first { path.move(to: p); first = false } else { path.addLine(to: p) }
        }
    }
    path.closeSubpath()
    return path
}

// ---- app-icon-macos.png ----
do {
    let rep = bitmap(1024, 1024)
    render(rep) { cg in
        // Apple's grid: the body is 824 x 824 at (100, 100) with a 185 pt continuous corner, whose
        // curve starts about 1.6 x 185 = 300 px from the corner. An n = 4 superellipse over 300 px
        // matches it (about 48 px in from the corner on the diagonal) and stays inside the
        // installer tile's own rounded corner, so the tile's outline never shows.
        let body = CGRect(x: 100, y: 100, width: 824, height: 824)
        cg.addPath(squircle(body, radius: 300, n: 4))
        cg.clip()
        // The installer icon (1024 px): glow to x = 53, outline 54...56 and 968...970, tile
        // inside 58...966. Take 60...964 so no outline pixel comes along.
        source.draw(in: body, from: NSRect(x: 60, y: 60, width: 904, height: 904), operation: .copy, fraction: 1)
    }
    save(rep, "app-icon-macos.png")
}

// ---- tray-template.png ----
// The glyph in the 44 px canvas, in pixels with y down. The tile is 34 px (17 pt; the menu bar is
// 22 pt high and the Human Interface Guidelines suggest artwork around 16 pt) at (5, 5), outlined
// with a 3 px (1.5 pt) stroke, so its inside starts 3 px in (x = 36 on the right).
let tileRect = CGRect(x: 5, y: 5, width: 34, height: 34)
let frameStroke: CGFloat = 3

/// The installer icon's lever, enters from the right edge with the chamfered end on the left. Its
/// proportions come from the installer icon, tidied for this size: a 45° chamfer, the top edge
/// falling 2.5 px across (as the line between the faces below it), and the left and bottom edges
/// on whole pixels so they stay sharp.
let leverOutline: [CGPoint] = [
    CGPoint(x: 14, y: 12), CGPoint(x: 39, y: 14.5), CGPoint(x: 39, y: 29),
    CGPoint(x: 10, y: 29), CGPoint(x: 10, y: 16),
]
let leverFall: CGFloat = 2.5 / 25 // how far the top edge and the face line drop per pixel right

/// The edges seen inside the lever, from the installer icon: the fold under the chamfer's corner,
/// straight down (end face | top face), then round the bend the line between the light top face
/// and the dark front face, parallel to the top edge, up to the frame. The fold is on whole pixels
/// (x = 13...15) and starts 2 px under the top edge so the lever's outline stays whole.
let foldTop = CGPoint(x: 14, y: 14)
let foldBend = CGPoint(x: 14, y: 21)
let faceEnd = CGPoint(x: tileRect.maxX - frameStroke,
                      y: foldBend.y + (tileRect.maxX - frameStroke - foldBend.x) * leverFall)

/// The tile outline and the lever, filled, with its inner edges cut out of the fill as 2 px
/// (1 pt) transparent lines.
func drawGlyph(_ cg: CGContext, color: NSColor) {
    func at(_ p: CGPoint) -> CGPoint { CGPoint(x: p.x, y: 44 - p.y) } // CoreGraphics is y up
    cg.setFillColor(color.cgColor)
    cg.setStrokeColor(color.cgColor)
    let frame = tileRect.insetBy(dx: frameStroke / 2, dy: frameStroke / 2)
    cg.addPath(squircle(frame, radius: frame.width * 0.30, n: 4))
    cg.setLineWidth(frameStroke)
    cg.strokePath()

    let body = CGMutablePath()
    for (i, p) in leverOutline.enumerated() {
        if i == 0 { body.move(to: at(p)) } else { body.addLine(to: at(p)) }
    }
    body.closeSubpath()
    cg.addPath(body)
    cg.fillPath()

    let edges = CGMutablePath()
    edges.move(to: at(foldTop))
    edges.addArc(tangent1End: at(foldBend), tangent2End: at(faceEnd), radius: 2)
    edges.addLine(to: at(faceEnd))
    cg.saveGState()
    cg.setBlendMode(.clear)
    cg.setLineWidth(2)
    cg.setLineCap(.butt) // ends flush: at the fold's top, and against the frame's inside
    cg.setLineJoin(.round)
    cg.addPath(edges)
    cg.strokePath()
    cg.restoreGState()
}

do {
    let rep = bitmap(44, 44)
    render(rep) { cg in drawGlyph(cg, color: .black) }
    save(rep, "tray-template.png")
}

if preview {
    let scale: CGFloat = 4, side: CGFloat = 44 * 4, gap: CGFloat = 24
    let rep = bitmap(Int(side * 2 + gap), Int(side))
    render(rep) { cg in
        NSColor(white: 0.93, alpha: 1).setFill(); NSRect(x: 0, y: 0, width: side, height: side).fill()
        NSColor(white: 0.15, alpha: 1).setFill(); NSRect(x: side + gap, y: 0, width: side, height: side).fill()
        cg.scaleBy(x: scale, y: scale)
        // In a transparency layer, so the cut-out lines clear only the glyph, not the background.
        cg.beginTransparencyLayer(auxiliaryInfo: nil)
        drawGlyph(cg, color: .black)
        cg.endTransparencyLayer()
        cg.translateBy(x: 44 + gap / scale, y: 0)
        cg.beginTransparencyLayer(auxiliaryInfo: nil)
        drawGlyph(cg, color: .white)
        cg.endTransparencyLayer()
    }
    save(rep, "tray-preview.png")
}
